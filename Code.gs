
const SHEET_PRODUCTS = "Products";
const SHEET_MOVEMENTS = "Movements";
const SHEET_USERS = "Users";

function doGet() {
  return jsonResponse({
    success: true,
    message: "IT Stock API is running"
  });
}

function doPost(e) {
  try {
    const request = JSON.parse(e.postData.contents);
    const action = request.action;
    let result;

    switch (action) {
      case "login":
        result = login(request);
        break;
      case "load":
        result = loadData();
        break;
      case "saveProduct":
        result = saveProduct(request.product, request.create);
        break;
      case "deleteProduct":
        result = deleteProduct(request.id);
        break;
      case "movement":
        result = recordMovement(request);
        break;
      case "importData":
        result = replaceData(request.data);
        break;
      default:
        throw new Error("ไม่พบคำสั่งที่ร้องขอ");
    }

    return jsonResponse({
      success: true,
      data: result
    });

  } catch (error) {
    return jsonResponse({
      success: false,
      message: error.message
    });
  }
}

function getSheet(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet()
    .getSheetByName(name);

  if (!sheet) throw new Error("ไม่พบชีต " + name);
  return sheet;
}

function jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

// LOGIN
function login(request) {
  const sheet = getSheet(SHEET_USERS);
  const rows = sheet.getDataRange().getValues();

  const user = rows.slice(1).find(row =>
    String(row[1]) === String(request.username) &&
    String(row[2]) === String(request.password)
  );

  if (!user) throw new Error("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");

  return {
    username: user[1],
    role: user[3]
  };
}

// LOAD DATA
function loadData() {
  const productSheet = getSheet(SHEET_PRODUCTS);
  const movementSheet = getSheet(SHEET_MOVEMENTS);

  const products = productSheet.getDataRange().getValues()
    .slice(1)
    .filter(row => row[0] !== "")
    .map(row => ({
      id: String(row[0]),
      code: row[1],
      name: row[2],
      category: row[3],
      price: Number(row[4]) || 0,
      qty: Number(row[5]) || 0,
      min: Number(row[6]) || 0,
      description: row[7],
      image: row[8]
    }));

  const movements = movementSheet.getDataRange().getValues()
    .slice(1)
    .filter(row => row[0] !== "")
    .map(row => ({
      id: String(row[0]),
      productId: String(row[1]),
      name: row[2],
      type: row[3],
      qty: Number(row[4]) || 0,
      note: row[5],
      date: row[6] instanceof Date
        ? row[6].toLocaleString("th-TH")
        : String(row[6] || "")
    }))
    .reverse();

  return { products, movements };
}

// SAVE PRODUCT
function saveProduct(product, create) {
  if (!product || !String(product.id || "").trim()) {
    throw new Error("ไม่พบ ID สินค้า");
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {
    const sheet = getSheet(SHEET_PRODUCTS);
    const rows = sheet.getDataRange().getValues();
    const index = rows.findIndex((row, i) =>
      i > 0 && String(row[0]) === String(product.id)
    );

    if (create && index > 0) {
      throw new Error("ID สินค้านี้มีอยู่แล้ว กรุณาลองบันทึกอีกครั้ง");
    }
    if (!create && index < 1) {
      throw new Error("ไม่พบสินค้าที่ต้องการแก้ไข");
    }

    const data = [
      String(product.id),
      product.code,
      product.name,
      product.category,
      Number(product.price),
      Number(product.qty),
      Number(product.min),
      product.description || "",
      product.image || ""
    ];

    if (create) {
      sheet.appendRow(data);
    } else {
      sheet.getRange(index + 1, 1, 1, data.length)
        .setValues([data]);
    }

    return { id: data[0] };
  } finally {
    lock.releaseLock();
  }
}

// DELETE PRODUCT
function deleteProduct(id) {
  const sheet = getSheet(SHEET_PRODUCTS);
  const rows = sheet.getDataRange().getValues();

  const index = rows.findIndex((row, i) =>
    i > 0 && String(row[0]) === String(id)
  );

  if (index < 1) throw new Error("ไม่พบสินค้า");

  sheet.deleteRow(index + 1);
  return true;
}

// STOCK MOVEMENT
function recordMovement(request) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {
    const productSheet = getSheet(SHEET_PRODUCTS);
    const movementSheet = getSheet(SHEET_MOVEMENTS);

    const rows = productSheet.getDataRange().getValues();
    const index = rows.findIndex((row, i) =>
      i > 0 && String(row[0]) === String(request.productId)
    );

    if (index < 1) throw new Error("ไม่พบสินค้า");

    const row = rows[index];
    const currentQty = Number(row[5]) || 0;
    const qty = Number(request.qty);
    const requestId = String(request.requestId || Utilities.getUuid());
    const movementRows = movementSheet.getDataRange().getValues();
    const alreadyRecorded = movementRows.slice(1).some(existing =>
      String(existing[0]) === requestId
    );

    if (alreadyRecorded) {
      return { newQty: currentQty, duplicate: true };
    }

    if (!Number.isInteger(qty) || qty < 1) {
      throw new Error("จำนวนสินค้าไม่ถูกต้อง");
    }

    if (request.type === "out" && qty > currentQty) {
      throw new Error("สินค้าในคลังมีไม่เพียงพอ");
    }

    if (!["in", "out"].includes(request.type)) {
      throw new Error("ประเภทการเคลื่อนไหวไม่ถูกต้อง");
    }

    const newQty = request.type === "in"
      ? currentQty + qty
      : currentQty - qty;

    productSheet.getRange(index + 1, 6).setValue(newQty);

    movementSheet.appendRow([
      requestId,
      String(request.productId),
      row[2],
      request.type,
      qty,
      request.note || "",
      new Date()
    ]);

    return { newQty };

  } finally {
    lock.releaseLock();
  }
}

// Replace product and movement rows from a validated JSON backup.
function replaceData(data) {
  if (!data || !Array.isArray(data.products) || !Array.isArray(data.movements)) {
    throw new Error("ไฟล์ JSON ต้องมี products และ movements เป็นรายการ");
  }

  const products = data.products.map(product => {
    if (!product || !product.code || !product.name) {
      throw new Error("ข้อมูลสินค้าในไฟล์ JSON ไม่ครบถ้วน");
    }

    const price = Number(product.price);
    const qty = Number(product.qty);
    const min = Number(product.min);
    if (!Number.isFinite(price) || price < 0 ||
        !Number.isInteger(qty) || qty < 0 ||
        !Number.isInteger(min) || min < 0) {
      throw new Error("จำนวนหรือราคาสินค้าในไฟล์ JSON ไม่ถูกต้อง");
    }

    return [
      String(product.id || Utilities.getUuid()),
      String(product.code),
      String(product.name),
      String(product.category || ""),
      price,
      qty,
      min,
      String(product.description || ""),
      String(product.image || "")
    ];
  });

  const movements = data.movements.slice().reverse().map(movement => {
    const qty = Number(movement && movement.qty);
    if (!movement || !["in", "out"].includes(movement.type) ||
        !Number.isInteger(qty) || qty < 1) {
      throw new Error("ประวัติการเคลื่อนไหวในไฟล์ JSON ไม่ถูกต้อง");
    }

    return [
      String(movement.id || Utilities.getUuid()),
      String(movement.productId || ""),
      String(movement.name || ""),
      movement.type,
      qty,
      String(movement.note || ""),
      String(movement.date || "")
    ];
  });

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {
    replaceSheetRows(getSheet(SHEET_PRODUCTS), products);
    replaceSheetRows(getSheet(SHEET_MOVEMENTS), movements);
    return { products: products.length, movements: movements.length };
  } finally {
    lock.releaseLock();
  }
}

function replaceSheetRows(sheet, rows) {
  const lastRow = sheet.getLastRow();
  const columns = sheet.getLastColumn();

  if (lastRow > 1 && columns > 0) {
    sheet.getRange(2, 1, lastRow - 1, columns).clearContent();
  }

  if (rows.length) {
    sheet.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
  }
}

// RUN ONCE TO CREATE HEADERS AND ADMIN USER
function setupDatabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const definitions = [
    [SHEET_PRODUCTS, [
      "id", "code", "name", "category", "price",
      "qty", "min", "description", "image"
    ]],
    [SHEET_MOVEMENTS, [
      "id", "product_id", "product_name", "type",
      "qty", "note", "created_at"
    ]],
    [SHEET_USERS, [
      "id", "username", "password", "role"
    ]]
  ];

  definitions.forEach(([name, headers]) => {
    let sheet = ss.getSheetByName(name);

    if (!sheet) sheet = ss.insertSheet(name);

    if (sheet.getLastRow() === 0) {
      sheet.appendRow(headers);
    }
  });

  const users = getSheet(SHEET_USERS);

  if (users.getLastRow() < 2) {
    users.appendRow([
      Utilities.getUuid(),
      "admin",
      "1234",
      "admin"
    ]);
  }
}
