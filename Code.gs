const SP = PropertiesService.getScriptProperties();
const SHEET_ID_KEY = 'PARISH_SHEET_ID';
const FOLDER_ID_KEY = 'PARISH_PHOTO_FOLDER_ID';
const PASSWORD_KEY = 'ADMIN_PASSWORD';
const HEADERS = ['ID','Name','Family','House','Phone','Address','PhotoURL','Status','CreatedAt'];

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle("St. Jude's Parish Directory")
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// Run once from the Apps Script editor after setting ADMIN_PASSWORD in Project Settings.
function initializeParishApp() {
  if (!SP.getProperty(PASSWORD_KEY)) throw new Error('Set ADMIN_PASSWORD in Project Settings > Script properties first.');
  let sheetId = SP.getProperty(SHEET_ID_KEY);
  let ss;
  if (sheetId) {
    ss = SpreadsheetApp.openById(sheetId);
  } else {
    ss = SpreadsheetApp.create("St Judes Parish Members Database");
    sheetId = ss.getId();
    SP.setProperty(SHEET_ID_KEY, sheetId);
  }
  let sh = ss.getSheetByName('Members') || ss.insertSheet('Members');
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
  }
  let folderId = SP.getProperty(FOLDER_ID_KEY);
  if (!folderId) {
    const folder = DriveApp.createFolder("St Judes Parish Member Photos");
    folderId = folder.getId();
    SP.setProperty(FOLDER_ID_KEY, folderId);
  }
  return {spreadsheetUrl:ss.getUrl(), photoFolderId:folderId};
}

function db_() {
  const id = SP.getProperty(SHEET_ID_KEY);
  if (!id) throw new Error('App not initialized. Follow the setup instructions in README.');
  return SpreadsheetApp.openById(id).getSheetByName('Members');
}
function rows_() {
  const sh = db_(), values = sh.getDataRange().getValues();
  if (values.length < 2) return [];
  return values.slice(1).map((r,i)=>({row:i+2,id:String(r[0]),name:String(r[1]||''),family:String(r[2]||''),house:String(r[3]||''),phone:String(r[4]||''),address:String(r[5]||''),photoUrl:String(r[6]||''),status:String(r[7]||'Active'),createdAt:String(r[8]||'')}));
}
function getPublicMembers(query) {
  const q = String(query||'').trim().toLowerCase();
  return rows_().filter(x=>x.status.toLowerCase()==='active' && (!q || [x.name,x.family,x.house].some(v=>v.toLowerCase().includes(q))))
    .map(x=>({id:x.id,name:x.name,family:x.family,house:x.house,photoUrl:x.photoUrl}));
}
function loginAdmin(password) {
  const saved = SP.getProperty(PASSWORD_KEY);
  if (!saved || String(password)!==saved) return {ok:false,message:'Incorrect password.'};
  const token = Utilities.getUuid()+Utilities.getUuid();
  CacheService.getScriptCache().put('admin:'+token,'1',21600);
  return {ok:true,token:token};
}
function requireAdmin_(token) {
  if (!token || CacheService.getScriptCache().get('admin:'+token)!=='1') throw new Error('Admin session expired. Please log in again.');
}
function getAdminData(token) {
  requireAdmin_(token);
  const all = rows_();
  return {members:all,stats:{total:all.length,active:all.filter(x=>x.status==='Active').length,families:[...new Set(all.map(x=>x.family).filter(Boolean))].length,inactive:all.filter(x=>x.status!=='Active').length}};
}
function saveMember(token, member) {
  requireAdmin_(token);
  member = member || {};
  if (!String(member.name||'').trim()) throw new Error('Member name is required.');
  const sh = db_(), all = rows_();
  const id = String(member.id||'').trim() || Utilities.getUuid();
  const existing = all.find(x=>x.id===id);
  const created = existing ? existing.createdAt : new Date().toISOString();
  const values = [id,String(member.name||'').trim(),String(member.family||'').trim(),String(member.house||'').trim(),String(member.phone||'').trim(),String(member.address||'').trim(),String(member.photoUrl||'').trim(),member.status==='Inactive'?'Inactive':'Active',created];
  if (existing) sh.getRange(existing.row,1,1,HEADERS.length).setValues([values]);
  else sh.appendRow(values);
  return {ok:true,id:id};
}
function deleteMember(token,id) {
  requireAdmin_(token);
  const found = rows_().find(x=>x.id===String(id));
  if (!found) throw new Error('Member not found.');
  db_().deleteRow(found.row);
  return {ok:true};
}
function uploadMemberPhoto(token, dataUrl, fileName) {
  requireAdmin_(token);
  if (!dataUrl || dataUrl.indexOf('base64,')<0) throw new Error('Invalid image data.');
  const folderId = SP.getProperty(FOLDER_ID_KEY);
  if (!folderId) throw new Error('Photo folder is not configured.');
  const parts = dataUrl.split('base64,');
  const mime = (parts[0].match(/data:(.*?);/)||[])[1] || 'image/jpeg';
  const bytes = Utilities.base64Decode(parts[1]);
  if (bytes.length > 5*1024*1024) throw new Error('Please choose an image smaller than 5 MB.');
  const safeName = String(fileName||'member-photo').replace(/[^a-zA-Z0-9._-]/g,'_');
  const file = DriveApp.getFolderById(folderId).createFile(Utilities.newBlob(bytes,mime,safeName));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK,DriveApp.Permission.VIEW);
  return {url:'https://drive.google.com/thumbnail?id='+file.getId()+'&sz=w500',fileId:file.getId()};
}
function logoutAdmin(token) {
  if (token) CacheService.getScriptCache().remove('admin:'+token);
  return {ok:true};
}
