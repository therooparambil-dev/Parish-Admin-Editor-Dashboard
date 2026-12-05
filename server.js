const express=require('express');
const {google}=require('googleapis');
const crypto=require('crypto');
const path=require('path');
const multer=require('multer');
const app=express();
app.use(express.json({limit:'12mb'}));
app.use(express.static(path.join(__dirname,'public')));
const PORT=process.env.PORT||10000;
const TAB='Families';
const UNITS_TAB='FamilyUnits';
const HEADERS=['FamilyID','FamilyName','HeadName','FamilyUnit','House','FamilyPhotoURL','MembersJSON','Status','CreatedAt','FamilyAddress'];
const sessions=new Map();
function clients(){
 if(!process.env.GOOGLE_SERVICE_ACCOUNT_JSON||!process.env.GOOGLE_SHEET_ID||!process.env.GOOGLE_DRIVE_FOLDER_ID)throw Error('Google connection is not configured. Check Render Environment variables.');
 let credentials;try{credentials=JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON)}catch{throw Error('GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON.')}
 const auth=new google.auth.GoogleAuth({credentials,scopes:['https://www.googleapis.com/auth/spreadsheets','https://www.googleapis.com/auth/drive']});
 return {sheets:google.sheets({version:'v4',auth}),drive:google.drive({version:'v3',auth})};
}
async function ensureTab(sheets){
 const id=process.env.GOOGLE_SHEET_ID;
 const meta=await sheets.spreadsheets.get({spreadsheetId:id});
 let tab=meta.data.sheets.find(x=>x.properties.title===TAB)?.properties;
 if(!tab){const r=await sheets.spreadsheets.batchUpdate({spreadsheetId:id,requestBody:{requests:[{addSheet:{properties:{title:TAB}}}]}});tab=r.data.replies[0].addSheet.properties;}
 const v=await sheets.spreadsheets.values.get({spreadsheetId:id,range:TAB+'!A1:J1'});
 if(!v.data.values||!v.data.values.length||String(v.data.values[0][9]||'')!=='FamilyAddress')await sheets.spreadsheets.values.update({spreadsheetId:id,range:TAB+'!A1:J1',valueInputOption:'RAW',requestBody:{values:[HEADERS]}});
 return tab;
}
async function ensureUnitsTab(sheets){
 const id=process.env.GOOGLE_SHEET_ID;const meta=await sheets.spreadsheets.get({spreadsheetId:id});let tab=meta.data.sheets.find(x=>x.properties.title===UNITS_TAB)?.properties;
 if(!tab){const r=await sheets.spreadsheets.batchUpdate({spreadsheetId:id,requestBody:{requests:[{addSheet:{properties:{title:UNITS_TAB}}}]}});tab=r.data.replies[0].addSheet.properties;}
 const v=await sheets.spreadsheets.values.get({spreadsheetId:id,range:UNITS_TAB+'!A1:A1'});if(!v.data.values||!v.data.values.length)await sheets.spreadsheets.values.update({spreadsheetId:id,range:UNITS_TAB+'!A1',valueInputOption:'RAW',requestBody:{values:[['FamilyUnit']]}});return tab;
}
async function familyUnits(){const {sheets}=clients();await ensureUnitsTab(sheets);const r=await sheets.spreadsheets.values.get({spreadsheetId:process.env.GOOGLE_SHEET_ID,range:UNITS_TAB+'!A2:A'});return (r.data.values||[]).map(x=>String(x[0]||'').trim()).filter(Boolean);}
async function rows(){
 const {sheets}=clients();await ensureTab(sheets);
 const r=await sheets.spreadsheets.values.get({spreadsheetId:process.env.GOOGLE_SHEET_ID,range:TAB+'!A:J'});
 return (r.data.values||[]).slice(1).map((v,i)=>{let members=[];try{members=JSON.parse(v[6]||'[]')}catch{}
 return {row:i+2,id:String(v[0]||''),familyName:String(v[1]||''),headName:String(v[2]||''),familyUnit:String(v[3]||''),house:String(v[4]||''),familyPhotoUrl:String(v[5]||''),members:Array.isArray(members)?members:[],status:String(v[7]||'Active'),createdAt:String(v[8]||''),familyAddress:String(v[9]||'').trim()||(Array.isArray(members)?String(members.find(m=>m.address)?.address||'').trim():'')};});
}
function admin(t){if(!t||!sessions.has(t)||sessions.get(t)<Date.now())throw Error('Admin session expired. Please log in again.')}
function publicFamily(f){return {id:f.id,familyName:f.familyName,headName:f.headName,familyUnit:f.familyUnit,house:f.house,familyPhotoUrl:f.familyPhotoUrl,familyAddress:f.familyAddress||'',members:f.members.map(m=>({serialNo:m.serialNo,name:m.name,nickname:m.nickname,work:m.work,phone:m.phone||'',dateOfBirth:m.dateOfBirth||'',studentClass:m.studentClass,isStudent:!!m.isStudent})).filter(m=>m.name),status:f.status};}

async function deleteDrivePhoto(photoUrl){
 const url=String(photoUrl||'');
 const marker=url.indexOf('id=');
 if(marker<0)throw Error('Could not find the old photo ID.');
 const fileId=decodeURIComponent(url.slice(marker+3).split('&')[0]);
 if(!fileId)throw Error('Old photo ID is empty.');
 if(!process.env.GOOGLE_DRIVE_UPLOAD_URL||!process.env.GOOGLE_DRIVE_UPLOAD_SECRET)throw Error('Photo deletion is not configured in Render.');
 const response=await fetch(process.env.GOOGLE_DRIVE_UPLOAD_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'delete',secret:process.env.GOOGLE_DRIVE_UPLOAD_SECRET,folderId:process.env.GOOGLE_DRIVE_FOLDER_ID,fileId})});
 const raw=await response.text();
 let result;try{result=JSON.parse(raw)}catch{throw Error('Google photo deletion returned a non-JSON response.');}
 if(!response.ok||!result.success)throw Error(result.error||'Could not delete old photo from Google Drive.');
 return true;
}
async function api(fn,a){
 if(fn==='getChurchPhotos'){
  const folderId='1Nl8BWbSuVyoIrahA34RiykHvQyVdGEwl';
  const {drive}=clients();
  const files=[];
  let pageToken;
  do{
   const result=await drive.files.list({q:"'"+folderId+"' in parents and trashed=false and mimeType contains 'image/'",pageSize:100,orderBy:'name',pageToken,fields:'nextPageToken,files(id,name,mimeType)'});
   files.push(...(result.data.files||[]));
   pageToken=result.data.nextPageToken;
  }while(pageToken);
  return {photos:files.map(file=>({id:file.id,name:file.name,url:'https://drive.google.com/thumbnail?id='+file.id+'&sz=w2000'}))};
 }
 if(fn==='getPublicFamilies'){const q=String(a[0]||'').toLowerCase().trim();return (await rows()).filter(f=>f.status==='Active'&&(!q||[f.familyName,f.headName,f.familyUnit,f.house,...f.members.flatMap(m=>[m.name,m.nickname,m.work])].join(' ').toLowerCase().includes(q))).map(publicFamily);}
 if(fn==='loginAdmin'){if(!process.env.ADMIN_PASSWORD)throw Error('Set ADMIN_PASSWORD in Render Environment first.');if(String(a[0]||'')!==process.env.ADMIN_PASSWORD)return {ok:false,message:'Incorrect password.'};const t=crypto.randomBytes(40).toString('hex');sessions.set(t,Date.now()+6*60*60*1000);return {ok:true,token:t};}
 if(fn==='logoutAdmin'){sessions.delete(a[0]);return {ok:true};}
 if(fn==='getFamilyUnits'){admin(a[0]);return {units:await familyUnits()};}
 if(fn==='addFamilyUnit'){admin(a[0]);const name=String(a[1]||'').trim();if(!name)throw Error('Enter a family unit name.');const existing=await familyUnits();if(existing.some(x=>x.toLowerCase()===name.toLowerCase()))throw Error('This family unit already exists.');const {sheets}=clients();await ensureUnitsTab(sheets);await sheets.spreadsheets.values.append({spreadsheetId:process.env.GOOGLE_SHEET_ID,range:UNITS_TAB+'!A:A',valueInputOption:'RAW',insertDataOption:'INSERT_ROWS',requestBody:{values:[[name]]}});return {ok:true,units:await familyUnits()};}
 if(fn==='renameFamilyUnit'){admin(a[0]);const oldName=String(a[1]||'').trim(),newName=String(a[2]||'').trim();if(!oldName||!newName)throw Error('Enter a unit name.');const units=await familyUnits();if(!units.includes(oldName))throw Error('Family unit not found.');if(units.some(x=>x.toLowerCase()===newName.toLowerCase()&&x!==oldName))throw Error('Another family unit already has that name.');const {sheets}=clients();await ensureUnitsTab(sheets);const ur=await sheets.spreadsheets.values.get({spreadsheetId:process.env.GOOGLE_SHEET_ID,range:UNITS_TAB+'!A2:A'});const idx=(ur.data.values||[]).findIndex(x=>String(x[0]||'').trim()===oldName);if(idx<0)throw Error('Family unit not found.');await sheets.spreadsheets.values.update({spreadsheetId:process.env.GOOGLE_SHEET_ID,range:UNITS_TAB+'!A'+(idx+2),valueInputOption:'RAW',requestBody:{values:[[newName]]}});const all=await rows();for(const f of all){if(f.familyUnit===oldName)await sheets.spreadsheets.values.update({spreadsheetId:process.env.GOOGLE_SHEET_ID,range:TAB+'!D'+f.row,valueInputOption:'RAW',requestBody:{values:[[newName]]}});}return {ok:true,units:await familyUnits()};}
 if(fn==='deleteFamilyUnit'){admin(a[0]);const name=String(a[1]||'').trim();const all=await rows();if(all.some(f=>f.familyUnit===name))throw Error('This unit is assigned to one or more families. Edit those families first, then remove the unit.');const {sheets}=clients();await ensureUnitsTab(sheets);const ur=await sheets.spreadsheets.values.get({spreadsheetId:process.env.GOOGLE_SHEET_ID,range:UNITS_TAB+'!A2:A'});const idx=(ur.data.values||[]).findIndex(x=>String(x[0]||'').trim()===name);if(idx<0)throw Error('Family unit not found.');await sheets.spreadsheets.batchUpdate({spreadsheetId:process.env.GOOGLE_SHEET_ID,requestBody:{requests:[{deleteDimension:{range:{sheetId:(await ensureUnitsTab(sheets)).sheetId,dimension:'ROWS',startIndex:idx+1,endIndex:idx+2}}}]}});return {ok:true,units:await familyUnits()};}
 if(fn==='getAdminData'){admin(a[0]);const all=await rows();return {families:all,units:await familyUnits(),stats:{families:all.length,people:all.reduce((n,f)=>n+f.members.length,0),active:all.filter(f=>f.status==='Active').length,inactive:all.filter(f=>f.status!=='Active').length}};}
 if(fn==='saveFamily'){
  admin(a[0]);const f=a[1]||{};if(!String(f.familyName||'').trim())throw Error('Family name is required.');
  const {sheets}=clients(),all=await rows();const id=String(f.id||'').trim()||crypto.randomUUID();const old=all.find(x=>x.id===id);
  const used=new Set(all.flatMap(x=>x.members.map(m=>String(m.serialNo||''))));
  let next=all.flatMap(x=>x.members.map(m=>Number(m.serialNo)||0)).reduce((n,v)=>Math.max(n,v),10000)+1;
  const members=(Array.isArray(f.members)?f.members:[]).map(m=>{let serial=String(m.serialNo||'').trim();if(!serial||!old?.members.some(x=>String(x.serialNo)===serial)){while(used.has(String(next)))next++;serial=String(next++);}if(used.has(serial)&&!old?.members.some(x=>String(x.serialNo)===serial))throw Error('Duplicate member serial number: '+serial);used.add(serial);return {serialNo:serial,name:String(m.name||'').trim(),nickname:String(m.nickname||'').trim(),work:String(m.work||'').trim(),dateOfBirth:String(m.dateOfBirth||'').trim(),isStudent:!!m.isStudent,studentClass:String(m.studentClass||'').trim(),phone:String(m.phone||'').trim(),address:String(m.address||old?.members.find(x=>String(x.serialNo)===serial)?.address||'').trim()};}).filter(m=>m.name);
  const values=[id,String(f.familyName).trim(),String(f.headName||'').trim(),String(f.familyUnit||'').trim(),String(f.house||'').trim(),String(f.familyPhotoUrl||'').trim(),JSON.stringify(members),f.status==='Inactive'?'Inactive':'Active',old?old.createdAt:new Date().toISOString(),String(f.familyAddress||old?.familyAddress||'').trim()];
  if(old)await sheets.spreadsheets.values.update({spreadsheetId:process.env.GOOGLE_SHEET_ID,range:TAB+'!A'+old.row+':J'+old.row,valueInputOption:'RAW',requestBody:{values:[values]}});
  else await sheets.spreadsheets.values.append({spreadsheetId:process.env.GOOGLE_SHEET_ID,range:TAB+'!A:I',valueInputOption:'RAW',insertDataOption:'INSERT_ROWS',requestBody:{values:[values]}});
  let photoCleanupWarning='';
  const oldPhoto=String(old?.familyPhotoUrl||'').trim();
  const newPhoto=String(f.familyPhotoUrl||'').trim();
  if(oldPhoto&&oldPhoto!==newPhoto){
   try{await deleteDrivePhoto(oldPhoto);}
   catch(err){photoCleanupWarning='Family saved, but the old photo could not be deleted: '+err.message;console.error(photoCleanupWarning);}
  }
  return {ok:true,id,members,photoCleanupWarning};
 }
 if(fn==='deleteFamily'){
  admin(a[0]);
  const f=(await rows()).find(x=>x.id===String(a[1]));
  if(!f)throw Error('Family not found.');
  const photoUrl=String(f.familyPhotoUrl||'');
  const idMarker=photoUrl.indexOf('id=');
  const photoId=idMarker>=0?photoUrl.slice(idMarker+3).split('&')[0]:'';
  if(photoId){
   if(!process.env.GOOGLE_DRIVE_UPLOAD_URL||!process.env.GOOGLE_DRIVE_UPLOAD_SECRET)throw Error('Photo deletion is not configured in Render.');
   const response=await fetch(process.env.GOOGLE_DRIVE_UPLOAD_URL,{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'delete',secret:process.env.GOOGLE_DRIVE_UPLOAD_SECRET,folderId:process.env.GOOGLE_DRIVE_FOLDER_ID,fileId:decodeURIComponent(photoId)})
   });
   const raw=await response.text();
   let result;try{result=JSON.parse(raw);}catch{throw Error('Google photo deletion returned a non-JSON response: '+raw.slice(0,180));}
   if(!response.ok||!result.success)throw Error(result.error||'Could not delete the family photo from Google Drive.');
  }
  const {sheets}=clients(),tab=await ensureTab(sheets);
  await sheets.spreadsheets.batchUpdate({spreadsheetId:process.env.GOOGLE_SHEET_ID,requestBody:{requests:[{deleteDimension:{range:{sheetId:tab.sheetId,dimension:'ROWS',startIndex:f.row-1,endIndex:f.row}}}]}});
  return {ok:true,photoDeleted:!!photoId};
 }
 if(fn==='uploadFamilyPhoto'){admin(a[0]);const data=String(a[1]||''),match=data.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);if(!match)throw Error('Invalid image data.');const buf=Buffer.from(match[2],'base64');if(buf.length>5*1024*1024)throw Error('Photo must be smaller than 5 MB.');if(!process.env.GOOGLE_DRIVE_UPLOAD_URL||!process.env.GOOGLE_DRIVE_UPLOAD_SECRET)throw Error('Set GOOGLE_DRIVE_UPLOAD_URL and GOOGLE_DRIVE_UPLOAD_SECRET in Render.');const response=await fetch(process.env.GOOGLE_DRIVE_UPLOAD_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:process.env.GOOGLE_DRIVE_UPLOAD_SECRET,folderId:process.env.GOOGLE_DRIVE_FOLDER_ID,name:String(a[2]||'family-photo').replace(/[^a-zA-Z0-9._-]/g,'_'),mimeType:match[1],base64:match[2]})});const result=await response.json();if(!response.ok||!result.url)throw Error(result.error||'Google Drive photo upload failed.');return {url:result.url};}
 throw Error('Unknown API operation.');
}
app.post('/api/:fn',async(req,res)=>{try{res.json(await api(req.params.fn,req.body.args||[]));}catch(e){console.error(e);res.status(400).json({error:e.message||'Server error'});}});
app.get('/health',(_,res)=>res.json({ok:true,service:'St. Jude Parish Directory'}));
app.listen(PORT,()=>console.log('Parish directory listening on '+PORT));