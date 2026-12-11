import {doc,collection,query,orderBy,limit,onSnapshot,runTransaction,serverTimestamp,setDoc,getDocFromServer} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import {onIdTokenChanged} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
const MASTER='Jhxd2XpkKXQcnlRYz0MX4g2ifu32';
export function createUserAdminRepository(db,auth){return {
 async adjust(uid,type,amountCents,reference,note,expectedBalance,operationId){
  const u=auth.currentUser;if(!u?.emailVerified||u.uid!==MASTER)throw Error('只有 owner 可以调整余额。');
  reference=String(reference||'').trim();note=String(note||'').trim();
  if(!/^[a-f0-9]{32}$/.test(operationId||''))throw Error('操作编号无效，请刷新页面后重试。');
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(uid)||!['credit','debit'].includes(type)||!Number.isSafeInteger(amountCents)||amountCents<=0||amountCents>999999999||!reference||reference.length>200||!note||note.length>300||!Number.isSafeInteger(expectedBalance)||expectedBalance<0)throw Error('请核对金额、Remark 和操作原因。');
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('owner-adjustment|'+operationId));const id=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
  const matchesPosted=(p,e)=>p?.uid===uid&&p.type===type&&p.amountCents===amountCents&&p.entryId===id&&e?.entryId===id&&e.source==='owner_console'&&e.operatorUid===u.uid&&e.reference===reference&&e.note===note&&e.beforeCents===expectedBalance;
  return runTransaction(db,async tx=>{const wref=doc(db,'wallets',uid),eref=doc(db,'wallets',uid,'entries',id),pref=doc(db,'paymentRefs',id),prior=await tx.get(pref),wallet=await tx.get(wref),entry=await tx.get(eref);
   if(prior.exists()){if(!matchesPosted(prior.data(),entry.exists()?entry.data():null))throw Error('本次操作编号已被使用，请先核对资金记录。');return {duplicate:true,id}}
   if(!wallet.exists())throw Error('用户尚未开通余额账户，请让用户先完成邮箱验证并登录。');const w=wallet.data();for(const k of ['balanceCents','totalCreditCents','totalDebitCents','totalRefundCents'])if(!Number.isSafeInteger(w[k])||w[k]<0)throw Error('余额账本异常，请先核对。');if(w.balanceCents!==w.totalCreditCents-w.totalDebitCents-w.totalRefundCents+(w.totalReturnCents||0))throw Error('账本金额不一致，停止调整。');if(w.balanceCents!==expectedBalance)throw Error('余额刚刚发生变化，请重新核对后提交。');const after=w.balanceCents+(type==='credit'?amountCents:-amountCents);if(after<0)throw Error('余额不足，不能扣成负数。');if(!Number.isSafeInteger(after))throw Error('金额超出范围。');
   tx.update(wref,{balanceCents:after,totalCreditCents:w.totalCreditCents+(type==='credit'?amountCents:0),totalDebitCents:w.totalDebitCents+(type==='debit'?amountCents:0),lastEntryId:id,updatedAt:serverTimestamp()});
   tx.set(eref,{entryId:id,uid,email:w.email,type,currency:'USD',amountCents,beforeCents:w.balanceCents,afterCents:after,reference,orderId:'',note,status:'posted',createdAt:serverTimestamp(),operatorUid:u.uid,source:'owner_console'});
   tx.set(pref,{uid,type,amountCents,entryId:id});return {duplicate:false,id}
  }).catch(async error=>{
   // A concurrent retry may lose the create race after the original transaction commits.
   // Confirm the immutable server receipt before reporting the operation as already posted.
   if(['permission-denied','aborted','unavailable','deadline-exceeded','unknown'].includes(error.code)){
    try{const [prior,entry]=await Promise.all([getDocFromServer(doc(db,'paymentRefs',id)),getDocFromServer(doc(db,'wallets',uid,'entries',id))]);if(prior.exists()&&entry.exists()&&matchesPosted(prior.data(),entry.data()))return {duplicate:true,id}}catch{}
   }
   throw error;
  });
 }
}}
export function initUserAdminBackend({db,auth}){window.mallUserAdminApi=createUserAdminRepository(db,auth);let stops=[],detailStop=null,generation=0,detailGeneration=0;const s={ready:false,isAdmin:false,users:[],wallets:[],usersReady:false,walletsReady:false,entries:[],entriesReady:false,error:''};const paint=()=>window.renderUserAdminSession?.({...s});
 window.mallUserAdminSelect=uid=>{const detailVersion=++detailGeneration;detailStop?.();detailStop=null;s.entries=[];s.entriesReady=false;paint();if(!s.isAdmin)return;const g=generation;detailStop=onSnapshot(query(collection(db,'wallets',uid,'entries'),orderBy('createdAt','desc'),limit(100)),{includeMetadataChanges:true},snap=>{if(g!==generation||detailVersion!==detailGeneration||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;s.entries=snap.docs.map(d=>({id:d.id,...d.data()}));s.entriesReady=true;paint()},()=>{s.error='资金记录暂时无法读取。';paint()})};
 onIdTokenChanged(auth,u=>{stops.forEach(f=>f());detailStop?.();detailStop=null;const g=++generation;Object.assign(s,{ready:true,isAdmin:!!u?.emailVerified&&u.uid===MASTER,users:[],wallets:[],usersReady:false,walletsReady:false,entries:[],entriesReady:false,error:''});paint();
  // Directory contains profile metadata only; passwords, cookies and private inventory are never copied.
  if(u){setDoc(doc(db,'userProfiles',u.uid),{uid:u.uid,email:u.email||'',displayName:u.displayName||'',photoURL:u.photoURL||'',updatedAt:serverTimestamp()}).catch(()=>{})}
  if(!s.isAdmin||window.supportSlug()!=='admin/users')return;
  for(const [name,key]of [['userProfiles','users'],['wallets','wallets']])stops.push(onSnapshot(collection(db,name),{includeMetadataChanges:true},snap=>{if(g!==generation||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;s[key]=snap.docs.map(d=>({id:d.id,...d.data()}));s[key+'Ready']=true;paint()},()=>{s.error='用户资料暂时无法核实，请重新连接。';s[key+'Ready']=false;paint()}));
 });window.addEventListener('offline',()=>{s.error='网络已断开，余额操作已暂停。';s.walletsReady=false;paint()});
}
