import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import {
  getFirestore, doc, setDoc, getDoc, collection, addDoc, query, where,
  onSnapshot, orderBy, serverTimestamp, updateDoc, getDocs
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyA_oBWYKgUNrJFWaePHqmkdr9CmACen_OQ",
  authDomain: "m-chat-a850f.firebaseapp.com",
  databaseURL: "https://m-chat-a850f-default-rtdb.firebaseio.com",
  projectId: "m-chat-a850f",
  storageBucket: "m-chat-a850f.firebasestorage.app",
  messagingSenderId: "358069974996",
  appId: "1:358069974996:web:a72c705a1402904ada8841",
  measurementId: "G-XV4P1G6ZGN"
};
const app = initializeApp(firebaseConfig), auth = getAuth(app), db = getFirestore(app), storage = getStorage(app);
const $ = id => document.getElementById(id);
let currentUser=null, currentProfile={}, currentPhone="";
let activeChatId=null, chatsCache=[], stopChats=null, stopMessages=null;

const now = d => d?.toDate ? d.toDate().toLocaleTimeString("ar-EG",{hour:"numeric",minute:"2-digit"}) : "الآن";
function errorText(e){
  const map={
    
    "auth/too-many-requests":"طلبات كثيرة. حاول لاحقاً.",
    
    "permission-denied":"صلاحيات قاعدة البيانات غير مضبوطة. راجع firestore.rules.",
    "firestore/permission-denied":"صلاحيات قاعدة البيانات غير مضبوطة."
  };
  return map[e.code] || e.message || "حصل خطأ غير متوقع.";
}
function setLoginError(t=""){ $("loginError").textContent=t; }
function getFullPhone(){
  let local=$("phoneInput").value.trim().replace(/\D/g,"").replace(/^0+/,"");
  return $("countryCode").value+local;
}
async function enterWithPhone(e){
  e?.preventDefault(); setLoginError("");
  const phone=getFullPhone();
  if(!/^\+[1-9]\d{7,14}$/.test(phone)){setLoginError("راجع مفتاح الدولة ورقم الهاتف.");return;}
  $("phoneContinueBtn").disabled=true; $("phoneContinueBtn").textContent="جاري الدخول...";
  try{
    // وضع تجريبي: لا يوجد SMS أو كود تحقق. ننشئ جلسة مجهولة ونربطها بالرقم المدخل.
    const credential=await signInAnonymously(auth);
    currentUser=credential.user; currentPhone=phone;
    localStorage.setItem("mchat_demo_phone",phone);
    const userRef=doc(db,"users",currentUser.uid);
    await setDoc(userRef,{uid:currentUser.uid,phoneNumber:phone,updatedAt:serverTimestamp()},{merge:true});
    const profileSnap=await getDoc(userRef); currentProfile=profileSnap.exists()?profileSnap.data():{};
    showApp(currentUser);
  }catch(e){setLoginError(errorText(e));}
  finally{$("phoneContinueBtn").disabled=false;$ ("phoneContinueBtn").textContent="دخول إلى M CHAT";}
}
function maskPhone(p){return p?.length>6?p.slice(0,3)+"••••"+p.slice(-3):p||"حساب M CHAT";}
function setAvatar(el, url, fallback="M"){
  if(!el)return; el.innerHTML="";
  if(url){const img=document.createElement("img");img.src=url;img.alt="صورة شخصية";img.className="avatar-image";el.appendChild(img)}
  else el.textContent=fallback;
}
function showMyPhoto(url){
  const img=$("myAvatarImage"), fallback=$("myAvatarFallback");
  if(url){img.src=url;img.classList.remove("hidden");fallback.classList.add("hidden")}
  else{img.removeAttribute("src");img.classList.add("hidden");fallback.classList.remove("hidden")}
  setAvatar($("settingsAvatar"),url,"M");
}
async function uploadProfilePhoto(file){
  if(!file||!currentUser)return;
  if(!["image/jpeg","image/png","image/webp"].includes(file.type)){alert("اختار صورة JPG أو PNG أو WEBP.");return}
  if(file.size>5*1024*1024){alert("حجم الصورة لازم يكون أقل من 5 ميجابايت.");return}
  const btn=$("choosePhotoBtn"); if(btn){btn.disabled=true;btn.textContent="جاري الرفع..."}
  try{
    const path=`profilePhotos/${currentUser.uid}/avatar-${Date.now()}`;
    const target=storageRef(storage,path);
    await uploadBytes(target,file,{contentType:file.type});
    const photoURL=await getDownloadURL(target);
    await setDoc(doc(db,"users",currentUser.uid),{uid:currentUser.uid,phoneNumber:currentPhone,photoURL,updatedAt:serverTimestamp()},{merge:true});
    currentProfile.photoURL=photoURL;showMyPhoto(photoURL);
  }catch(e){alert("تعذر رفع الصورة: "+errorText(e)+"\nتأكد من تفعيل Firebase Storage ونشر قواعده.")}
  finally{if(btn){btn.disabled=false;btn.textContent="تغيير الصورة"}$("profilePhotoInput").value=""}
}
function showApp(user){
  $("myName").textContent=currentProfile.displayName||maskPhone(currentPhone);
  showMyPhoto(currentProfile.photoURL||"");
  $("loginDialog").close();
  if(stopChats)stopChats();
  const q=query(collection(db,"chats"),where("members","array-contains",user.uid),orderBy("updatedAt","desc"));
  stopChats=onSnapshot(q,snap=>{
    chatsCache=snap.docs.map(d=>({id:d.id,...d.data()}));
    renderList();
    if(activeChatId && !chatsCache.some(c=>c.id===activeChatId)){activeChatId=null;showWelcome();}
  },e=>console.error("chats listener",e));
}
function renderList(){
  const filter=$("searchInput").value.trim().toLowerCase(), root=$("chatList");root.innerHTML="";
  chatsCache.filter(c=>(c.memberPhones||[]).some(p=>p!==currentPhone)&&((c.memberPhones||[]).join(" ").toLowerCase().includes(filter)||(c.lastMessage||"").toLowerCase().includes(filter))).forEach(c=>{
    const peer=(c.memberPhones||[]).find(p=>p!==currentPhone)||"محادثة";
    const el=document.createElement("div");el.className="chat-item"+(c.id===activeChatId?" active":"");
    el.innerHTML='<div class="avatar">M</div><div class="chat-meta"><b></b><small></small></div><span class="chat-time"></span>';
    el.querySelector("b").textContent=maskPhone(peer);el.querySelector("small").textContent=c.lastMessage||"ابدأ المحادثة";
    el.querySelector(".chat-time").textContent=now(c.updatedAt);el.onclick=()=>openChat(c.id);root.appendChild(el);
  });
}
function showWelcome(){
  if(stopMessages){stopMessages();stopMessages=null}
  $("welcome").classList.remove("hidden");$("messages").classList.add("hidden");$("messageForm").classList.add("hidden");
  $("activeName").textContent="أهلاً بيك في M CHAT";$("activeStatus").textContent="اختار محادثة وابدأ الكلام";
}
function openChat(id){
  const c=chatsCache.find(x=>x.id===id);if(!c)return;
  activeChatId=id;renderList();
  const peer=(c.memberPhones||[]).find(p=>p!==currentPhone)||"محادثة";
  $("welcome").classList.add("hidden");$("messages").classList.remove("hidden");$("messageForm").classList.remove("hidden");
  $("activeName").textContent=maskPhone(peer);$("activeStatus").textContent="محادثة خاصة";
  $("activeAvatar").textContent="M";
  if(stopMessages)stopMessages();
  const q=query(collection(db,"chats",id,"messages"),orderBy("createdAt","asc"));
  stopMessages=onSnapshot(q,snap=>{
    const box=$("messages");box.innerHTML="";
    snap.forEach(ds=>{
      const m=ds.data(),d=document.createElement("div");d.className="message"+(m.senderUid===currentUser.uid?" mine":"");
      const p=document.createElement("p");p.textContent=m.text;
      const small=document.createElement("small");small.textContent=now(m.createdAt);
      d.append(p,small);box.appendChild(d);
    });
    box.scrollTop=box.scrollHeight;
  },e=>console.error("messages listener",e));
}
async function createChat(){
  const peerPhoneRaw=$("friendInput").value.trim();
  const peerPhone=peerPhoneRaw.startsWith("+")?"+"+peerPhoneRaw.replace(/\D/g,""):"+20"+peerPhoneRaw.replace(/^0+/,"").replace(/\D/g,"");
  if(!/^\+[1-9]\d{7,14}$/.test(peerPhone)||peerPhone===currentPhone){alert("اكتب رقم موبايل صحيح ومختلف عن رقمك.");return}
  try{
    const peerQuery=query(collection(db,"users"),where("phoneNumber","==",peerPhone));
    const peerResults=await getDocs(peerQuery);
    if(peerResults.empty){alert("الرقم ده لسه مسجلش في M CHAT التجريبي.");return}
    const peerDoc=peerResults.docs[0], peerUid=peerDoc.id, peer=peerDoc.data();
    const existing=chatsCache.find(c=>(c.members||[]).includes(peerUid));
    if(existing){openChat(existing.id);$("newChatDialog").close();return}
    const members=[currentUser.uid,peerUid].sort();
    const ref=await addDoc(collection(db,"chats"),{
      members,memberPhones:[currentPhone,peer.phoneNumber],
      createdBy:currentUser.uid,lastMessage:"",updatedAt:serverTimestamp(),createdAt:serverTimestamp()
    });
    $("newChatDialog").close();$("friendInput").value="";
    // Wait for listener to receive the newly created conversation.
    setTimeout(()=>openChat(ref.id),400);
  }catch(e){alert(errorText(e))}
}
$("messageForm").addEventListener("submit",async e=>{
  e.preventDefault();const text=$("messageInput").value.trim();
  if(!text||!activeChatId||!currentUser)return;
  $("messageInput").disabled=true;
  try{
    await addDoc(collection(db,"chats",activeChatId,"messages"),{
      text,senderUid:currentUser.uid,createdAt:serverTimestamp()
    });
    await updateDoc(doc(db,"chats",activeChatId),{lastMessage:text,updatedAt:serverTimestamp()});
    $("messageInput").value="";
  }catch(e){alert(errorText(e))}
  finally{$("messageInput").disabled=false;$("messageInput").focus()}
});
$("loginForm").addEventListener("submit",enterWithPhone);
$("newChatBtn").onclick=$("welcomeNewBtn").onclick=()=>$("newChatDialog").showModal();
$("newChatForm").addEventListener("submit",e=>{if(e.submitter?.value==="cancel")return;e.preventDefault();createChat()});
$("settingsBtn").onclick=()=>$("settingsDialog").showModal();
$("changeNameBtn").onclick=async()=>{try{localStorage.removeItem("mchat_demo_phone");await signOut(auth);location.reload()}catch(e){alert(errorText(e))}};
$("searchInput").addEventListener("input",renderList);
$("emojiBtn").onclick=()=>$("emojiTray").classList.toggle("hidden");
$("emojiTray").onclick=e=>{const t=e.target.textContent.trim();if(t.length<=2){$("messageInput").value+=t;$("messageInput").focus()}$("emojiTray").classList.add("hidden")};
$("profilePhotoBtn").onclick=()=>$ ("profilePhotoInput").click();
$("choosePhotoBtn").onclick=()=>$ ("profilePhotoInput").click();
$("profilePhotoInput").addEventListener("change",e=>uploadProfilePhoto(e.target.files?.[0]));
$("infoBtn").onclick=()=>alert("M CHAT — رسائل متزامنة عبر Firestore. الدخول برقم الهاتف، والصلاحيات مرتبطة بمعرّف الحساب UID. هذه نسخة اختبار بدون تحقق من ملكية رقم الهاتف.");
onAuthStateChanged(auth,async user=>{
  currentUser=user;
  if(user){
    currentPhone=localStorage.getItem("mchat_demo_phone")||"";
    if(!currentPhone){$("loginDialog").showModal();return;}
    try{
      const userRef=doc(db,"users",user.uid);
      await setDoc(userRef,{uid:user.uid,phoneNumber:currentPhone,updatedAt:serverTimestamp()},{merge:true});
      const profileSnap=await getDoc(userRef);currentProfile=profileSnap.exists()?profileSnap.data():{};
      showApp(user);
    }catch(e){console.error(e);setLoginError(errorText(e));$("loginDialog").showModal()}
  }else{
    if(stopChats)stopChats();if(stopMessages)stopMessages();
    $("loginDialog").showModal();
  }
});
