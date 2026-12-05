const express = require('express');
const { google } = require('googleapis');
const crypto = require('crypto');
const multer = require('multer');
const path = require('path');

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
app.use(express.json({ limit: '8mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 10000;
const HEADERS = ['ID','Name','Family','House','Phone','Address','PhotoURL','Status','CreatedAt','Unit','Class'];
const sessions = new Map();

function googleClients() {
  if (!process.env.GOOGLE_SERVICE_ACCOUNT_JSON || !process.env.GOOGLE_SHEET_ID || !process.env.GOOGLE_DRIVE_FOLDER_ID) {
    throw new Error('Google connection is not configured. Add the Google service account JSON, Sheet ID and Drive folder ID in Render Environment.');
  }
  let credentials;
  try { credentials = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON); }
  catch { throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON.'); }
  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets','https://www.googleapis.com/auth/drive']
  });
  return { sheets: google.sheets({version:'v4',auth}), drive: google.drive({version:'v3',auth}) };
}
async function getRows() {
  const {sheets} = googleClients();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  const response = await sheets.spreadsheets.values.get({spreadsheetId,range:'Members!A:K'});
  const values = response.data.values || [];
  if (!values.length) {
    await sheets.spreadsheets.values.update({
      spreadsheetId, range:'Members!A1:K1', valueInputOption:'RAW',
      requestBody:{values:[HEADERS]}
    });
    return [];
  }
  return values.slice(1).map((r,i)=>({
    row:i+2,id:String(r[0]||''),name:String(r[1]||''),family:String(r[2]||''),
    house:String(r[3]||''),phone:String(r[4]||''),address:String(r[5]||''),
    photoUrl:String(r[6]||''),status:String(r[7]||'Active'),createdAt:String(r[8]||''),unit:String(r[9]||''),studentClass:String(r[10]||'')
  }));
}
function requireAdmin(token) {
  if (!token || !sessions.has(token)) throw new Error('Admin session expired. Please log in again.');
}
async function api(fn,args) {
  if (fn === 'getPublicMembers') {
    const q = String(args[0]||'').trim().toLowerCase();
    return (await getRows()).filter(x=>x.status.toLowerCase()==='active' &&
      (!q || [x.name,x.family,x.house].some(v=>v.toLowerCase().includes(q))))
      .map(x=>({id:x.id,name:x.name,family:x.family,house:x.house,photoUrl:x.photoUrl,unit:x.unit,studentClass:x.studentClass}));
  }
  if (fn === 'loginAdmin') {
    if (!process.env.ADMIN_PASSWORD) throw new Error('Set ADMIN_PASSWORD in Render Environment first.');
    if (String(args[0]||'') !== process.env.ADMIN_PASSWORD) return {ok:false,message:'Incorrect password.'};
    const token = crypto.randomBytes(40).toString('hex');
    sessions.set(token,Date.now()+6*60*60*1000);
    return {ok:true,token};
  }
  if (fn === 'logoutAdmin') { sessions.delete(args[0]); return {ok:true}; }
  if (fn === 'getAdminData') {
    requireAdmin(args[0]);
    const all = await getRows();
    return {members:all,stats:{total:all.length,active:all.filter(x=>x.status==='Active').length,
      families:[...new Set(all.map(x=>x.family).filter(Boolean))].length,inactive:all.filter(x=>x.status!=='Active').length}};
  }
  if (fn === 'saveMember') {
    requireAdmin(args[0]);
    const m=args[1]||{};
    if (!String(m.name||'').trim()) throw new Error('Member name is required.');
    const {sheets}=googleClients(), all=await getRows();
    const id=String(m.id||'').trim()||crypto.randomUUID();
    const old=all.find(x=>x.id===id);
    const values=[id,String(m.name||'').trim(),String(m.family||'').trim(),String(m.house||'').trim(),
      String(m.phone||'').trim(),String(m.address||'').trim(),String(m.photoUrl||'').trim(),
      m.status==='Inactive'?'Inactive':'Active',old?old.createdAt:new Date().toISOString(),String(m.unit||'').trim(),String(m.studentClass||'').trim()];
    if(old) await sheets.spreadsheets.values.update({spreadsheetId:process.env.GOOGLE_SHEET_ID,
      range:'Members!A'+old.row+':K'+old.row,valueInputOption:'RAW',requestBody:{values:[values]}});
    else await sheets.spreadsheets.values.append({spreadsheetId:process.env.GOOGLE_SHEET_ID,
      range:'Members!A:K',valueInputOption:'RAW',insertDataOption:'INSERT_ROWS',requestBody:{values:[values]}});
    return {ok:true,id};
  }
  if (fn === 'deleteMember') {
    requireAdmin(args[0]);
    const all=await getRows(), found=all.find(x=>x.id===String(args[1]));
    if(!found) throw new Error('Member not found.');
    const {sheets}=googleClients();
    await sheets.spreadsheets.batchUpdate({spreadsheetId:process.env.GOOGLE_SHEET_ID,
      requestBody:{requests:[{deleteDimension:{range:{sheetId:Number(process.env.GOOGLE_SHEET_TAB_ID||0),
        dimension:'ROWS',startIndex:found.row-1,endIndex:found.row}}}]}});
    return {ok:true};
  }
  if (fn === 'uploadMemberPhoto') {
    requireAdmin(args[0]);
    const dataUrl=String(args[1]||''), match=dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if(!match) throw new Error('Invalid image data.');
    const buffer=Buffer.from(match[2],'base64');
    if(buffer.length>5*1024*1024) throw new Error('Please choose an image smaller than 5 MB.');
    const {drive}=googleClients();
    const safeName=String(args[2]||'member-photo').replace(/[^a-zA-Z0-9._-]/g,'_');
    const created=await drive.files.create({requestBody:{name:safeName,mimeType:match[1],parents:[process.env.GOOGLE_DRIVE_FOLDER_ID]},
      media:{mimeType:match[1],body:require('stream').Readable.from(buffer)},fields:'id'});
    await drive.permissions.create({fileId:created.data.id,requestBody:{role:'reader',type:'anyone'}});
    return {url:'https://drive.google.com/thumbnail?id='+created.data.id+'&sz=w500',fileId:created.data.id};
  }
  throw new Error('Unknown API operation.');
}
app.post('/api/:fn', async (req,res)=>{
  try { res.json(await api(req.params.fn,req.body.args||[])); }
  catch(e) { console.error(e); res.status(400).json({error:e.message||'Server error'}); }
});
app.get('/health',(_req,res)=>res.json({ok:true,service:'St. Jude’s Parish Directory'}));
app.listen(PORT,()=>console.log('Parish directory listening on '+PORT));
