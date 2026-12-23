const API_URL = "https://script.google.com/macros/s/AKfycbzPR_1IFLYGgVXJ1fThC5N2tA-PAw50PEWANVcQthbQvzCpWcYC0yPKRyDtYotAgKabjA/exec";
const THEME_KEY = "it_stock_theme";
const AUTH_KEY = "it_stock_demo_auth";
const LOCAL_DATA_KEY = "it_stock_local_backup";

const placeholderImage = "https://placehold.co/96x96/eef3fb/6b83a8?text=IT";

let products = [];
let movements = [];
let dataMode = "unknown";
let hasUnsyncedLocalData = false;

const $ = id => document.getElementById(id);
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
const formatMoney = value => new Intl.NumberFormat("th-TH",{style:"currency",currency:"THB",maximumFractionDigits:2}).format(Number(value)||0);
const getStatus = product => product.qty <= 0 ? "out" : product.qty <= product.min ? "low" : "normal";
const statusBadge = product => {
  const status = getStatus(product);
  const labels = {normal:"ปกติ",low:"ใกล้หมด",out:"หมดสต็อก"};
  return `<span class="status ${status}">${labels[status]}</span>`;
};
async function apiCall(action, data = {}) {
  let response;
  try {
    response = await fetch(API_URL, {
      method: "POST",
      body: JSON.stringify({ action, ...data })
    });
  } catch {
    const error = new Error("เชื่อมต่อ Google Sheets ไม่ได้");
    error.isNetworkError = true;
    throw error;
  }

  if (!response.ok) {
    const error = new Error(`Google Apps Script ตอบกลับผิดพลาด (${response.status})`);
    error.isNetworkError = response.status >= 500;
    throw error;
  }

  let result;
  try {
    result = await response.json();
  } catch {
    const error = new Error("อ่านข้อมูลตอบกลับจาก Google Apps Script ไม่ได้");
    error.isNetworkError = true;
    throw error;
  }

  if (!result.success) {
    throw new Error(result.message || "เกิดข้อผิดพลาด");
  }

  return result.data;
}

function setDataMode(mode, pending = hasUnsyncedLocalData) {
  dataMode = mode;
  hasUnsyncedLocalData = pending;
  const status = $("storageStatus");
  status.dataset.mode = mode;
  $("storageStatusTitle").textContent = mode === "sheets"
    ? "เชื่อมต่อ Google Sheets"
    : mode === "local"
      ? "ใช้ข้อมูลในเครื่อง"
      : "ยังไม่เชื่อมต่อ";
  $("storageStatusDetail").textContent = mode === "sheets"
    ? "บันทึกข้อมูลออนไลน์แล้ว"
    : mode === "local"
      ? pending ? "มีข้อมูลรอซิงก์กับ Sheets" : "ใช้งานสำเนาในเครื่อง"
      : "กำลังตรวจสอบฐานข้อมูล";
  $("syncLocal").classList.toggle("hidden", mode !== "local");
  $("syncLocal").innerHTML = pending
    ? '<i class="bi bi-cloud-upload"></i> ซิงก์ข้อมูลในเครื่อง'
    : '<i class="bi bi-arrow-repeat"></i> ลองเชื่อมต่อ Sheets';
}

function persistLocalSnapshot(pending = hasUnsyncedLocalData) {
  try {
    localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify({
      products,
      movements,
      pendingSync: pending
    }));
    return true;
  } catch (error) {
    console.error("Could not save local inventory backup:", error);
    showToast("บันทึกสำเนาในเครื่องไม่สำเร็จ");
    return false;
  }
}

function readLocalSnapshot() {
  const raw = localStorage.getItem(LOCAL_DATA_KEY);
  if (!raw) return null;

  const snapshot = JSON.parse(raw);
  if (!snapshot || !Array.isArray(snapshot.products) || !Array.isArray(snapshot.movements)) {
    throw new Error("ไฟล์สำรองในเครื่องมีรูปแบบไม่ถูกต้อง");
  }
  return snapshot;
}

function activateLocalMode(pending = hasUnsyncedLocalData) {
  setDataMode("local", pending);
  persistLocalSnapshot(pending);
  renderAll();
}

async function loadFromSheets() {
  const data = await apiCall("load");
  if (!data || !Array.isArray(data.products) || !Array.isArray(data.movements)) {
    throw new Error("ข้อมูลที่ได้รับจาก Google Sheets ไม่ถูกต้อง");
  }
  products = data.products;
  movements = data.movements;
  setDataMode("sheets", false);
  persistLocalSnapshot(false);
  renderAll();
}

function createLocalId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createUniqueProductId() {
  let id;
  do {
    id = createLocalId();
  } while (products.some(product => String(product.id) === id));
  return id;
}

async function saveChange(action, payload, applyLocally) {
  if (dataMode === "sheets") {
    try {
      await apiCall(action, payload);
    } catch (error) {
      if (!error.isNetworkError) throw error;
      applyLocally();
      activateLocalMode(true);
      return "local";
    }

    try {
      await loadFromSheets();
      return "sheets";
    } catch (error) {
      if (!error.isNetworkError) throw error;
      applyLocally();
      setDataMode("local", false);
      persistLocalSnapshot(false);
      renderAll();
      return "sheets-updated";
    }
  }

  applyLocally();
  activateLocalMode(true);
  return "local";
}

function normalizeImportData(data) {
  if (!data || !Array.isArray(data.products) || !Array.isArray(data.movements)) {
    throw new Error("ไฟล์ JSON ต้องมี products และ movements เป็นรายการ");
  }

  const importedProducts = data.products.map((product, index) => {
    if (!product || typeof product !== "object") {
      throw new Error(`ข้อมูลสินค้าแถว ${index + 1} ใน JSON ไม่ถูกต้อง`);
    }
    const price = Number(product.price);
    const qty = Number(product.qty);
    const min = Number(product.min);
    if (!String(product.code || "").trim() || !String(product.name || "").trim() ||
        !Number.isFinite(price) || price < 0 || !Number.isInteger(qty) || qty < 0 ||
        !Number.isInteger(min) || min < 0) {
      throw new Error(`ข้อมูลสินค้าแถว ${index + 1} ใน JSON ไม่ถูกต้อง`);
    }
    return {
      id: String(product.id || createLocalId()),
      code: String(product.code).trim(),
      name: String(product.name).trim(),
      category: String(product.category || ""),
      price,
      qty,
      min,
      description: String(product.description || ""),
      image: String(product.image || "")
    };
  });

  const codes = importedProducts.map(product => product.code.toLowerCase());
  if (new Set(codes).size !== codes.length) throw new Error("ไฟล์ JSON มีรหัสสินค้าซ้ำกัน");

  const importedMovements = data.movements.map((movement, index) => {
    if (!movement || typeof movement !== "object") {
      throw new Error(`ประวัติการเคลื่อนไหวแถว ${index + 1} ใน JSON ไม่ถูกต้อง`);
    }
    const qty = Number(movement.qty);
    if (!["in", "out"].includes(movement.type) ||
        !Number.isInteger(qty) || qty < 1) {
      throw new Error(`ประวัติการเคลื่อนไหวแถว ${index + 1} ใน JSON ไม่ถูกต้อง`);
    }
    return {
      id: String(movement.id || createLocalId()),
      productId: String(movement.productId || ""),
      name: String(movement.name || ""),
      type: movement.type,
      qty,
      note: String(movement.note || ""),
      date: String(movement.date || "")
    };
  });

  return { products: importedProducts, movements: importedMovements };
}

function setInventoryData(data) {
  products = data.products;
  movements = data.movements;
}

let connectionMonitor = null;
async function checkSheetsConnection() {
  if (dataMode !== "sheets") return;
  try {
    const response = await fetch(API_URL);
    if (!response.ok) throw new Error("Google Sheets is unavailable");
    const result = await response.json();
    if (!result.success) throw new Error("Google Sheets is unavailable");
  } catch {
    setDataMode("local", false);
    persistLocalSnapshot(false);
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

$("productForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const form = event.currentTarget;
  if (form.dataset.submitting === "true") return;

  const id = $("editId").value;
  const code = $("productCode").value.trim();
  const duplicate = products.some(p=>p.code.toLowerCase()===code.toLowerCase() && String(p.id)!==id);
  if(duplicate) return showToast("รหัสสินค้านี้มีอยู่แล้ว");
  if(id && !products.some(product=>String(product.id)===id)) {
    return showToast("ไม่พบสินค้าที่ต้องการแก้ไข");
  }
  const product = {
    id:id || createUniqueProductId(), code,
    name:$("productName").value.trim(),
    category:$("productCategory").value,
    price:Number($("productPrice").value),
    qty:Number($("productQty").value),
    min:Number($("productMin").value),
    image:$("productImage").value.trim(),
    description:$("productDescription").value.trim()
  };
  if(!product.name || !product.code || product.price<0 || product.qty<0 || product.min<0) return showToast("กรุณาตรวจสอบข้อมูลให้ถูกต้อง");
  const submitButton = form.querySelector('button[type="submit"]');
  const submitLabel = submitButton.innerHTML;
  form.dataset.submitting = "true";
  submitButton.disabled = true;
  submitButton.textContent = "กำลังบันทึก...";
  try {
    const result = await saveChange("saveProduct", { product, create: !id }, () => {
      const index = products.findIndex(item => String(item.id) === String(product.id));
      if (index >= 0) products[index] = product;
      else products.unshift(product);
    });
    closeModal();
    showToast(result === "local"
      ? "บันทึกในเครื่องแล้ว รอซิงก์กับ Google Sheets"
      : id ? "แก้ไขข้อมูลสินค้าเรียบร้อย" : "เพิ่มสินค้าเรียบร้อย");
  } catch (error) {
    showToast(error.message);
  } finally {
    form.dataset.submitting = "false";
    submitButton.disabled = false;
    submitButton.innerHTML = submitLabel;
  }
});

$("productTable").addEventListener("click",async event=>{
  const detail=event.target.closest("[data-detail]");
  const edit=event.target.closest("[data-edit]");
  const del=event.target.closest("[data-delete]");
  if(detail){const product=products.find(p=>String(p.id)===detail.dataset.detail);openDetail(product);return;}
  if(edit){
    const product=products.find(p=>String(p.id)===edit.dataset.edit);
    if(product) openModal(product);
  }
  if(del){
    const product=products.find(p=>String(p.id)===del.dataset.delete);
    if(product && confirm(`ต้องการลบ ${product.name} หรือไม่?`)){
      try {
        const result = await saveChange("deleteProduct", { id: product.id }, () => {
          products = products.filter(item => String(item.id) !== String(product.id));
        });
        showToast(result === "local"
          ? "ลบในเครื่องแล้ว รอซิงก์กับ Google Sheets"
          : "ลบสินค้าเรียบร้อย");
      } catch (error) {
        showToast(error.message);
      }
    }
  }
});

$("movementForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const form = event.currentTarget;
  if (form.dataset.submitting === "true") return;

  const id=$("movementProduct").value;
  const qty=Number($("movementQty").value);
  const type=document.querySelector('input[name="type"]:checked').value;
  const note=$("movementNote").value.trim();
  const product=products.find(p=>String(p.id)===id);
  if(!product) return showToast("กรุณาเลือกสินค้า");
  if(!Number.isInteger(qty)||qty<1) return showToast("กรุณาระบุจำนวนให้ถูกต้อง");
  if(type==="out" && qty>product.qty) return showToast("สินค้าในคลังมีไม่เพียงพอ");
  const submitButton = form.querySelector('button[type="submit"]');
  const submitLabel = submitButton.innerHTML;
  const requestId = createLocalId();
  form.dataset.submitting = "true";
  submitButton.disabled = true;
  submitButton.textContent = "กำลังบันทึก...";
  try {
    const result = await saveChange("movement", { productId: id, qty, type, note, requestId }, () => {
      const localProduct = products.find(item => String(item.id) === id);
      if (!localProduct) throw new Error("ไม่พบสินค้าในข้อมูลเครื่อง");
      if (type === "out" && qty > localProduct.qty) {
        throw new Error("สินค้าในคลังมีไม่เพียงพอ");
      }
      localProduct.qty += type === "in" ? qty : -qty;
      movements.unshift({
        id: requestId,
        productId: id,
        name: localProduct.name,
        type,
        qty,
        note,
        date: new Date().toLocaleString("th-TH")
      });
    });
    event.target.reset();
    showToast(result === "local"
      ? "บันทึกในเครื่องแล้ว รอซิงก์กับ Google Sheets"
      : type==="in"?"รับสินค้าเข้าเรียบร้อย":"เบิกสินค้าออกเรียบร้อย");
  } catch (error) {
    showToast(error.message);
  } finally {
    form.dataset.submitting = "false";
    submitButton.disabled = false;
    submitButton.innerHTML = submitLabel;
  }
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

function downloadJsonBackup() {
  const backup = {
    format: "it-stock-manager",
    version: 1,
    exportedAt: new Date().toISOString(),
    products,
    movements
  };
  const url = URL.createObjectURL(new Blob(
    [JSON.stringify(backup, null, 2)],
    { type: "application/json" }
  ));
  const link = document.createElement("a");
  link.href = url;
  link.download = `it-stock-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function importJsonBackup(file) {
  const parsed = JSON.parse(await file.text());
  const imported = normalizeImportData(parsed);

  if (dataMode === "sheets") {
    try {
      await apiCall("importData", { data: imported });
    } catch (error) {
      if (!error.isNetworkError) throw error;
      setInventoryData(imported);
      activateLocalMode(true);
      return "local";
    }

    setInventoryData(imported);
    try {
      await loadFromSheets();
      return "sheets";
    } catch (error) {
      if (!error.isNetworkError) throw error;
      setDataMode("local", false);
      persistLocalSnapshot(false);
      renderAll();
      return "sheets-updated";
    }
  }

  setInventoryData(imported);
  activateLocalMode(true);
  return "local";
}

async function syncLocalData() {
  if (!hasUnsyncedLocalData) {
    try {
      await loadFromSheets();
      showToast("เชื่อมต่อ Google Sheets แล้ว");
    } catch (error) {
      showToast(error.message);
    }
    return;
  }

  if (!confirm("ข้อมูลในเครื่องจะเขียนทับสินค้าและประวัติทั้งหมดใน Google Sheets ต้องการดำเนินการหรือไม่?")) {
    return;
  }

  try {
    await apiCall("importData", { data: { products, movements } });
    setDataMode("local", false);
    persistLocalSnapshot(false);
    try {
      await loadFromSheets();
      showToast("ซิงก์ข้อมูลกับ Google Sheets เรียบร้อย");
    } catch (error) {
      if (!error.isNetworkError) throw error;
      showToast("ส่งข้อมูลไป Sheets แล้ว แต่โหลดข้อมูลยืนยันไม่ได้");
    }
  } catch (error) {
    showToast(error.message);
  }
}

$("exportJson").addEventListener("click", downloadJsonBackup);
$("importJson").addEventListener("click", () => $("importJsonFile").click());
$("importJsonFile").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  const destination = dataMode === "sheets"
    ? "สินค้าและประวัติทั้งหมดใน Google Sheets"
    : "ข้อมูลสินค้าและประวัติในเครื่อง";
  if (!confirm(`การนำเข้าไฟล์นี้จะแทนที่${destination} ต้องการดำเนินการหรือไม่?`)) {
    event.target.value = "";
    return;
  }
  try {
    const result = await importJsonBackup(file);
    showToast(result === "local"
      ? "นำเข้าในเครื่องแล้ว รอซิงก์กับ Google Sheets"
      : "นำเข้า JSON เรียบร้อย");
  } catch (error) {
    showToast(error.message || "อ่านไฟล์ JSON ไม่สำเร็จ");
  } finally {
    event.target.value = "";
  }
});
$("syncLocal").addEventListener("click", syncLocalData);

function showApplication() {
  $("loginScreen").classList.add("hidden");
  $("appShell").classList.remove("hidden");
  renderAll();
  if (!connectionMonitor) {
    connectionMonitor = setInterval(checkSheetsConnection, 30000);
  }
}
$("loginForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const user=$("loginUser").value.trim();
  const password=$("loginPassword").value;
  try {
    await apiCall("login", { username: user, password });
    sessionStorage.setItem(AUTH_KEY,"true");
    $("loginError").textContent="";
    let snapshot = null;
    try {
      snapshot = readLocalSnapshot();
    } catch (error) {
      showToast(error.message);
    }
    if (snapshot && snapshot.pendingSync) {
      setInventoryData(snapshot);
      setDataMode("local", true);
      showApplication();
      return;
    }
    try {
      await loadFromSheets();
    } catch (error) {
      if (!error.isNetworkError) throw error;
      if (!snapshot) throw new Error("เชื่อมต่อ Sheets ไม่ได้และไม่มีข้อมูลสำรองในเครื่อง");
      setInventoryData(snapshot);
      setDataMode("local", Boolean(snapshot.pendingSync));
      renderAll();
    }
    showApplication();
  } catch (error) {
    $("loginError").textContent=error.message;
  }
});
$("logoutBtn").addEventListener("click",()=>{
  clearInterval(connectionMonitor);
  connectionMonitor = null;
  sessionStorage.removeItem(AUTH_KEY);
  $("appShell").classList.add("hidden");
  $("loginScreen").classList.remove("hidden");
  $("loginPassword").value="";
  showPage("dashboard");
});
if(sessionStorage.getItem(AUTH_KEY)==="true"){
  let localSnapshot = null;
  try {
    localSnapshot = readLocalSnapshot();
  } catch (error) {
    $("loginError").textContent = error.message;
  }
  if (localSnapshot && localSnapshot.pendingSync) {
    setInventoryData(localSnapshot);
    setDataMode("local", true);
    showApplication();
  } else {
    loadFromSheets()
      .then(showApplication)
      .catch(error=>{
      if (error.isNetworkError) {
        try {
          if (!localSnapshot) throw new Error("ไม่มีข้อมูลสำรองในเครื่อง");
          setInventoryData(localSnapshot);
          setDataMode("local", Boolean(localSnapshot.pendingSync));
          showApplication();
          return;
        } catch (localError) {
          $("loginError").textContent=`${error.message}: ${localError.message}`;
        }
      } else {
        $("loginError").textContent=error.message;
      }
      sessionStorage.removeItem(AUTH_KEY);
    });
  }
}
