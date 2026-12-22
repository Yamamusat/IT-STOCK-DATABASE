const STORAGE_KEY = "it_stock_products";
const MOVEMENT_KEY = "it_stock_movements";
const THEME_KEY = "it_stock_theme";
const AUTH_KEY = "it_stock_demo_auth";

const placeholderImage = "https://placehold.co/96x96/eef3fb/6b83a8?text=IT";
const initialProducts = [
  {id:1,code:"IT-001",name:"Notebook Lenovo IdeaPad",category:"คอมพิวเตอร์",price:18500,qty:8,min:3,description:"โน้ตบุ๊กสำหรับทำงาน",image:"https://images.unsplash.com/photo-149 laptop?auto=format&fit=crop&w=160&q=80".replace("149 laptop","1496181133206-80ce9b88a853")},
  {id:2,code:"IT-002",name:"Mouse Logitech M331",category:"อุปกรณ์ต่อพ่วง",price:390,qty:4,min:5,description:"เมาส์ไร้สาย",image:"https://images.unsplash.com/photo-1527814050087-3793815479db?auto=format&fit=crop&w=160&q=80"},
  {id:3,code:"IT-003",name:"SSD Kingston 1TB",category:"อุปกรณ์จัดเก็บข้อมูล",price:2190,qty:12,min:4,description:"SSD 1TB",image:"https://images.unsplash.com/photo-159787 roupa?auto=format&fit=crop&w=160&q=80".replace("159787 roupa","1597872200969-2b65d6bd5f5f")},
  {id:4,code:"IT-004",name:"Router TP-Link",category:"อุปกรณ์เครือข่าย",price:1590,qty:2,min:3,description:"Router Wi-Fi",image:"https://images.unsplash.com/photo-1606904825846-647eb07f5be2?auto=format&fit=crop&w=160&q=80"},
  {id:5,code:"IT-005",name:"Mechanical Keyboard",category:"อุปกรณ์ต่อพ่วง",price:1290,qty:15,min:5,description:"คีย์บอร์ด Mechanical",image:"https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=160&q=80"}
];

function loadData(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? structuredClone(fallback) : JSON.parse(raw);
  } catch {
    return structuredClone(fallback);
  }
}
let products = loadData(STORAGE_KEY, initialProducts);
let movements = loadData(MOVEMENT_KEY, []);
if (!Array.isArray(products)) products = structuredClone(initialProducts);
if (!Array.isArray(movements)) movements = [];

const $ = id => document.getElementById(id);
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
const formatMoney = value => new Intl.NumberFormat("th-TH",{style:"currency",currency:"THB",maximumFractionDigits:2}).format(Number(value)||0);
const getStatus = product => product.qty <= 0 ? "out" : product.qty <= product.min ? "low" : "normal";
const statusBadge = product => {
  const status = getStatus(product);
  const labels = {normal:"ปกติ",low:"ใกล้หมด",out:"หมดสต็อก"};
  return `<span class="status ${status}">${labels[status]}</span>`;
};
function saveData() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
    localStorage.setItem(MOVEMENT_KEY, JSON.stringify(movements));
  } catch {
    showToast("ไม่สามารถบันทึกข้อมูลได้ พื้นที่จัดเก็บอาจเต็ม");
  }
}
function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}
function productImage(item) {
  const url = item.image && /^https?:\/\//i.test(item.image) ? item.image : placeholderImage;
  return `<img class="product-thumb" src="${escapeHTML(url)}" alt="${escapeHTML(item.name)}" loading="lazy" onerror="this.onerror=null;this.src='${placeholderImage}'">`;
}

function renderDashboard() {
  const totalUnits = products.reduce((sum,p)=>sum+Number(p.qty||0),0);
  const low = products.filter(p=>getStatus(p)!=="normal").length;
  const totalValue = products.reduce((sum,p)=>sum+Number(p.price||0)*Number(p.qty||0),0);
  $("totalProducts").textContent = products.length;
  $("totalUnits").textContent = totalUnits.toLocaleString("th-TH");
  $("lowProducts").textContent = low;
  $("totalValue").textContent = formatMoney(totalValue);

  const lowProducts = products.filter(p=>getStatus(p)!=="normal");
  $("lowStockTable").innerHTML = lowProducts.length ? lowProducts.map(p=>`
    <tr><td><div class="product-cell">${productImage(p)}<span class="product-name">${escapeHTML(p.name)}</span></div></td><td>${escapeHTML(p.code)}</td><td>${escapeHTML(p.category)}</td><td>${p.qty}</td><td>${statusBadge(p)}</td></tr>
  `).join("") : `<tr><td colspan="5">ไม่มีสินค้าใกล้หมด</td></tr>`;

  $("recentActivity").innerHTML = movements.slice(0,5).map(activityHTML).join("") || `<p class="empty-state">ยังไม่มีรายการเคลื่อนไหว</p>`;
  renderCategoryChart();
  renderMovementChart();
}
const chartColors = ["#3478e5","#8065d8","#1ba97b","#d98a21","#d66b91","#6c9da8"];
function renderCategoryChart() {
  const totals = {};
  products.forEach(p => totals[p.category] = (totals[p.category]||0) + 1);
  const entries = Object.entries(totals);
  const total = products.length;
  $("categoryTotal").textContent = total;
  let cursor = 0;
  const segments = entries.map(([name,count],i)=>{
    const start = cursor;
    cursor += total ? count/total*100 : 0;
    return `${chartColors[i%chartColors.length]} ${start}% ${cursor}%`;
  });
  $("categoryDonut").style.background = total ? `conic-gradient(${segments.join(",")})` : "conic-gradient(var(--border) 0 100%)";
  $("categoryLegend").innerHTML = entries.length ? entries.map(([name,count],i)=>`
    <div class="legend-item"><i class="legend-dot" style="background:${chartColors[i%chartColors.length]}"></i><span>${escapeHTML(name)} (${count})</span></div>
  `).join("") : `<span>ยังไม่มีข้อมูล</span>`;
}
function renderMovementChart() {
  const latest = movements.slice(0,7).reverse();
  const max = Math.max(1,...latest.map(m=>Number(m.qty)||0));
  $("movementChart").innerHTML = latest.length ? latest.map((m,i)=>{
    const height = Math.max(4,(Number(m.qty)||0)/max*100);
    const label = String(i+1);
    return `<div class="bar-group"><div class="bar ${m.type}" style="height:${height}% " title="${m.type==="in"?"รับเข้า":"เบิกออก"} ${m.qty}"></div><span class="bar-label">${label}</span></div>`;
  }).join("") : `<p class="empty-state">ยังไม่มีข้อมูลการเคลื่อนไหว</p>`;
}
function activityHTML(item) {
  const isIn = item.type === "in";
  return `<div class="activity-item"><div class="activity-left"><span class="activity-symbol ${isIn?"in":"out"}"><i class="bi ${isIn?"bi-box-arrow-in-down":"bi-box-arrow-up"}"></i></span><div><b>${escapeHTML(item.name)}</b><small>${isIn?"รับสินค้าเข้า":"เบิกสินค้าออก"} · ${escapeHTML(item.date)}${item.note?` · ${escapeHTML(item.note)}`:""}</small></div></div><strong class="activity-qty ${isIn?"in":"out"}">${isIn?"+":"−"}${Number(item.qty)||0}</strong></div>`;
}

function renderProducts() {
  const search = $("searchInput").value.toLowerCase().trim();
  const category = $("categoryFilter").value;
  const status = $("statusFilter").value;
  const filtered = products.filter(p=>
    (p.name+" "+p.code+" "+p.category).toLowerCase().includes(search) &&
    (!category || p.category===category) &&
    (!status || getStatus(p)===status)
  );
  $("productTable").innerHTML = filtered.length ? filtered.map(p=>`
    <tr>
      <td><button class="product-detail-trigger" type="button" data-detail="${p.id}"><span class="product-cell">${productImage(p)}<span><b class="product-name">${escapeHTML(p.name)}</b><small class="product-sub">${escapeHTML(p.description||"คลิกเพื่อดูรายละเอียด")} · <span class="detail-hint">ดูรายละเอียด</span></small></span></span></button></td>
      <td>${escapeHTML(p.code)}</td><td>${escapeHTML(p.category)}</td><td>${formatMoney(p.price)}</td><td>${p.qty}</td><td>${statusBadge(p)}</td>
      <td><button class="action-edit" data-edit="${p.id}" aria-label="แก้ไข"><i class="bi bi-pencil"></i></button><button class="action-delete" data-delete="${p.id}" aria-label="ลบ"><i class="bi bi-trash"></i></button></td>
    </tr>`).join("") : `<tr><td colspan="7">ไม่พบข้อมูลสินค้า</td></tr>`;
  $("productCount").textContent = `แสดง ${filtered.length} จาก ${products.length} รายการ`;
  renderCategoryFilter();
}
function renderCategoryFilter() {
  const select = $("categoryFilter"), current = select.value;
  const categories = [...new Set(products.map(p=>p.category))];
  select.innerHTML = `<option value="">ทุกหมวดหมู่</option>` + categories.map(c=>`<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join("");
  select.value = categories.includes(current) ? current : "";
}
function renderMovementProducts() {
  $("movementProduct").innerHTML = `<option value="">เลือกสินค้า</option>` + products.map(p=>`<option value="${p.id}">${escapeHTML(p.code)} - ${escapeHTML(p.name)} (เหลือ ${p.qty})</option>`).join("");
}
function renderMovements() {
  $("movementHistory").innerHTML = movements.map(activityHTML).join("") || `<p class="empty-state">ยังไม่มีประวัติรายการ</p>`;
}
function renderAll() {
  renderDashboard();
  renderProducts();
  renderMovementProducts();
  renderMovements();
}

const modal = $("productModal");
const detailModal = $("detailModal");
let activeDetailProduct = null;
function detailGalleryImages(product) {
  const categoryImages = {
    "คอมพิวเตอร์": ["photo-1496181133206-80ce9b88a853", "photo- laptop".replace("photo- laptop","photo-1517336714731-489689fd1ca8"), "photo-1498050108023-c5249f4df085"],
    "อุปกรณ์ต่อพ่วง": ["photo-1527814050087-3793815479db", "photo-1587829741301-dc798b83add3", "photo-1527864550417-7fd91fc51a46"],
    "อุปกรณ์จัดเก็บข้อมูล": ["photo-1597872200969-2b65d6bd5f5f", "photo-1531492746076-161ca9bcad58", "photo-1591488320449-011701bb6704"],
    "อุปกรณ์เครือข่าย": ["photo-1606904825846-647eb07f5be2", "photo-1558494949-ef010cbdcc31", "photo-1551703599-6b3e8379aa8b"]
  };
  const urls = [product.image, ...(categoryImages[product.category] || categoryImages["อุปกรณ์ต่อพ่วง"]).map(id=>`https://images.unsplash.com/${id}?auto=format&fit=crop&w=900&q=85`)];
  return [...new Set(urls.filter(url=>url && /^https?:\/\//i.test(url)))].slice(0,4);
}
function openDetail(product) {
  if (!product) return;
  activeDetailProduct = product;
  $("detailName").textContent = product.name;
  $("detailProductName").textContent = product.name;
  $("detailCode").textContent = product.code;
  $("detailStatus").innerHTML = statusBadge(product);
  $("detailDescription").textContent = product.description || "ยังไม่มีคำอธิบายสินค้า";
  $("detailPrice").textContent = formatMoney(product.price);
  $("detailCategory").textContent = product.category || "ไม่ระบุ";
  $("detailQty").textContent = `${Number(product.qty)||0} ชิ้น`;
  $("detailMin").textContent = `${Number(product.min)||0} ชิ้น`;
  $("detailValue").textContent = formatMoney((Number(product.price)||0)*(Number(product.qty)||0));
  const images = detailGalleryImages(product);
  const main = $("detailMainImage");
  main.src = images[0] || placeholderImage;
  main.onerror = () => { main.onerror=null; main.src=placeholderImage; };
  $("detailThumbnails").innerHTML = images.map((url,index)=>`<button type="button" class="detail-thumb ${index===0?"active":""}" data-image="${escapeHTML(url)}" aria-label="ดูภาพที่ ${index+1}"><img src="${escapeHTML(url)}" alt="ภาพสินค้า ${index+1}" onerror="this.style.opacity='.25'"></button>`).join("");
  detailModal.classList.add("show");
  detailModal.setAttribute("aria-hidden","false");
}
function closeDetail(){detailModal.classList.remove("show");detailModal.setAttribute("aria-hidden","true");}
$("detailThumbnails").addEventListener("click",event=>{
  const thumb=event.target.closest("[data-image]"); if(!thumb) return;
  $("detailMainImage").src=thumb.dataset.image;
  document.querySelectorAll(".detail-thumb").forEach(el=>el.classList.toggle("active",el===thumb));
});
$("closeDetail").addEventListener("click",closeDetail);
$("detailCloseBtn").addEventListener("click",closeDetail);
detailModal.addEventListener("click",event=>{if(event.target===detailModal)closeDetail();});
$("detailEditBtn").addEventListener("click",()=>{const product=activeDetailProduct;closeDetail();if(product)openModal(product);});
function openModal(product=null) {
  $("productForm").reset();
  $("editId").value = product ? product.id : "";
  $("modalTitle").textContent = product ? "แก้ไขข้อมูลสินค้า" : "เพิ่มสินค้าใหม่";
  $("productCode").value = product?.code || "";
  $("productName").value = product?.name || "";
  $("productCategory").value = product?.category || "";
  $("productPrice").value = product?.price ?? "";
  $("productQty").value = product?.qty ?? "";
  $("productMin").value = product?.min ?? 5;
  $("productImage").value = product?.image || "";
  $("productDescription").value = product?.description || "";
  modal.classList.add("show");
  $("productCode").focus();
}
function closeModal(){modal.classList.remove("show");}

$("productForm").addEventListener("submit",event=>{
  event.preventDefault();
  const id = $("editId").value;
  const code = $("productCode").value.trim();
  const duplicate = products.some(p=>p.code.toLowerCase()===code.toLowerCase() && String(p.id)!==id);
  if(duplicate) return showToast("รหัสสินค้านี้มีอยู่แล้ว");
  const product = {
    id:id?Number(id):Date.now(), code,
    name:$("productName").value.trim(),
    category:$("productCategory").value,
    price:Number($("productPrice").value),
    qty:Number($("productQty").value),
    min:Number($("productMin").value),
    image:$("productImage").value.trim(),
    description:$("productDescription").value.trim()
  };
  if(!product.name || !product.code || product.price<0 || product.qty<0 || product.min<0) return showToast("กรุณาตรวจสอบข้อมูลให้ถูกต้อง");
  if(id){
    const index=products.findIndex(p=>String(p.id)===id);
    if(index!==-1) products[index]=product;
    showToast("แก้ไขข้อมูลสินค้าเรียบร้อย");
  }else{
    products.unshift(product);
    showToast("เพิ่มสินค้าเรียบร้อย");
  }
  saveData();renderAll();closeModal();
});

$("productTable").addEventListener("click",event=>{
  const detail=event.target.closest("[data-detail]");
  const edit=event.target.closest("[data-edit]");
  const del=event.target.closest("[data-delete]");
  if(detail){const product=products.find(p=>p.id===Number(detail.dataset.detail));openDetail(product);return;}
  if(edit){
    const product=products.find(p=>p.id===Number(edit.dataset.edit));
    if(product) openModal(product);
  }
  if(del){
    const product=products.find(p=>p.id===Number(del.dataset.delete));
    if(product && confirm(`ต้องการลบ ${product.name} หรือไม่?`)){
      products=products.filter(p=>p.id!==product.id);
      saveData();renderAll();showToast("ลบสินค้าเรียบร้อย");
    }
  }
});

$("movementForm").addEventListener("submit",event=>{
  event.preventDefault();
  const id=Number($("movementProduct").value);
  const qty=Number($("movementQty").value);
  const type=document.querySelector('input[name="type"]:checked').value;
  const note=$("movementNote").value.trim();
  const product=products.find(p=>p.id===id);
  if(!product) return showToast("กรุณาเลือกสินค้า");
  if(!Number.isInteger(qty)||qty<1) return showToast("กรุณาระบุจำนวนให้ถูกต้อง");
  if(type==="out" && qty>product.qty) return showToast("สินค้าในคลังมีไม่เพียงพอ");
  product.qty += type==="in" ? qty : -qty;
  movements.unshift({id:Date.now(),name:product.name,type,qty,note,date:new Date().toLocaleString("th-TH")});
  saveData();renderAll();event.target.reset();showToast(type==="in"?"รับสินค้าเข้าเรียบร้อย":"เบิกสินค้าออกเรียบร้อย");
});

function showPage(page) {
  document.querySelectorAll(".page").forEach(section=>section.classList.toggle("active",section.id===page));
  document.querySelectorAll(".nav-link").forEach(button=>button.classList.toggle("active",button.dataset.page===page));
  const titles={dashboard:"ภาพรวม",products:"จัดการสินค้า",movements:"รับเข้า / เบิกออก"};
  $("pageTitle").textContent=titles[page]||"ภาพรวม";
  $("sidebar").classList.remove("open");
}
document.querySelectorAll(".nav-link").forEach(button=>button.addEventListener("click",()=>showPage(button.dataset.page)));
document.querySelectorAll("[data-go]").forEach(button=>button.addEventListener("click",()=>showPage(button.dataset.go)));
$("addProduct").addEventListener("click",()=>openModal());
$("quickAdd").addEventListener("click",()=>openModal());
$("closeModal").addEventListener("click",closeModal);
$("cancelModal").addEventListener("click",closeModal);
modal.addEventListener("click",event=>{if(event.target===modal)closeModal();});
document.addEventListener("keydown",event=>{if(event.key==="Escape"){closeModal();closeDetail();}});
$("menuToggle").addEventListener("click",()=>$("sidebar").classList.toggle("open"));
$("searchInput").addEventListener("input",renderProducts);
$("categoryFilter").addEventListener("change",renderProducts);
$("statusFilter").addEventListener("change",renderProducts);
$("today").textContent=new Date().toLocaleDateString("th-TH",{day:"numeric",month:"short",year:"numeric"});

function applyTheme(theme) {
  document.documentElement.dataset.theme=theme;
  localStorage.setItem(THEME_KEY,theme);
  $("themeToggle").innerHTML=theme==="dark"?'<i class="bi bi-sun"></i>':'<i class="bi bi-moon-stars"></i>';
}
applyTheme(localStorage.getItem(THEME_KEY) || "light");
$("themeToggle").addEventListener("click",()=>applyTheme(document.documentElement.dataset.theme==="dark"?"light":"dark"));

function showApplication() {
  $("loginScreen").classList.add("hidden");
  $("appShell").classList.remove("hidden");
  renderAll();
}
$("loginForm").addEventListener("submit",event=>{
  event.preventDefault();
  const user=$("loginUser").value.trim();
  const password=$("loginPassword").value;
  if(user==="admin" && password==="1234"){
    sessionStorage.setItem(AUTH_KEY,"true");
    $("loginError").textContent="";
    showApplication();
  }else{
    $("loginError").textContent="ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง";
  }
});
$("logoutBtn").addEventListener("click",()=>{
  sessionStorage.removeItem(AUTH_KEY);
  $("appShell").classList.add("hidden");
  $("loginScreen").classList.remove("hidden");
  $("loginPassword").value="";
  showPage("dashboard");
});
if(sessionStorage.getItem(AUTH_KEY)==="true") showApplication();
