import { getHeaders, getValidSession, isOwner, supabaseRequest } from "./supabase.js";

const ingredientsPath = "/rest/v1/Ingredients";
const dishIngredientsPath = "/rest/v1/DishIngredients";
const unitLabels = {
  g: "g",
  kg: "kg",
  ml: "ml",
  l: "l",
  stuk: "stuk"
};

let ingredients = [];
let scannerControls = null;
let scannerSessionId = 0;
let barcodeReaderLibraryPromise = null;
let recipeLoadId = 0;

async function getOwnerSession() {
  const session = await getValidSession();
  if (!session || !isOwner(session.user)) {
    throw new Error("Je Eigenaar-sessie ontbreekt. Log opnieuw in.");
  }
  return session;
}

function makeJsonHeaders(session) {
  const headers = getHeaders(session.access_token);
  headers["Content-Type"] = "application/json";
  return headers;
}

function formatQuantity(quantity) {
  return new Intl.NumberFormat("nl-NL", {
    maximumFractionDigits: 3
  }).format(Number(quantity));
}

function createText(tagName, className, text) {
  const element = document.createElement(tagName);
  element.className = className;
  element.textContent = text;
  return element;
}

async function loadIngredients() {
  const list = document.getElementById("ingredient-list");
  const message = document.getElementById("ingredient-list-message");
  message.textContent = "Voorraad laden...";
  list.replaceChildren();
  ingredients = [];
  updateRecipeIngredientOptions();

  try {
    const session = await getOwnerSession();
    const result = await supabaseRequest(
      ingredientsPath + "?select=id,name,barcode,unit,stock_quantity,is_important&order=name.asc",
      { method: "GET", headers: getHeaders(session.access_token) }
    );
    if (!Array.isArray(result)) {
      throw new Error("Supabase stuurde geen geldige ingrediëntenlijst terug.");
    }

    ingredients = result;
    result.forEach((ingredient) => list.appendChild(makeIngredientRow(ingredient)));
    message.textContent = result.length ? "" : "Er zijn nog geen ingrediënten toegevoegd.";
    updateRecipeIngredientOptions();
    return true;
  } catch (error) {
    message.textContent = "Ingrediënten laden is mislukt: " + error.message;
    return false;
  }
}

function makeIngredientRow(ingredient) {
  const row = document.createElement("article");
  row.className = "ingredient-admin-item";

  const details = document.createElement("div");
  details.className = "ingredient-admin-details";
  details.appendChild(createText("h4", "", ingredient.name));
  if (ingredient.barcode) {
    details.appendChild(createText("p", "", "Barcode: " + ingredient.barcode));
  }

  const stock = document.createElement("strong");
  stock.className = Number(ingredient.stock_quantity) <= 0 && ingredient.is_important
    ? "ingredient-stock ingredient-stock-empty"
    : "ingredient-stock";
  stock.textContent = formatQuantity(ingredient.stock_quantity) + " " + unitLabels[ingredient.unit];
  details.appendChild(stock);

  const importantLabel = document.createElement("label");
  importantLabel.className = "ingredient-important-toggle";
  const importantInput = document.createElement("input");
  importantInput.type = "checkbox";
  importantInput.checked = ingredient.is_important;
  importantInput.setAttribute("aria-label", ingredient.name + " als belangrijk ingrediënt instellen");
  const importantText = document.createElement("span");
  importantText.textContent = "Belangrijk";
  importantLabel.appendChild(importantInput);
  importantLabel.appendChild(importantText);

  importantInput.onchange = async () => {
    const previousValue = ingredient.is_important;
    importantInput.disabled = true;
    try {
      const session = await getOwnerSession();
      const headers = makeJsonHeaders(session);
      headers.Prefer = "return=representation";
      const updated = await supabaseRequest(
        ingredientsPath + "?id=eq." + encodeURIComponent(ingredient.id),
        {
          method: "PATCH",
          headers: headers,
          body: JSON.stringify({ is_important: importantInput.checked })
        }
      );
      if (!Array.isArray(updated) || updated.length !== 1) {
        throw new Error("De instelling voor belangrijk ingrediënt is niet bevestigd.");
      }
      ingredient.is_important = importantInput.checked;
      await loadIngredients();
    } catch (error) {
      importantInput.checked = previousValue;
      document.getElementById("ingredient-list-message").textContent =
        "Belangrijk ingrediënt bijwerken is mislukt: " + error.message;
    } finally {
      importantInput.disabled = false;
    }
  };

  const stockControls = document.createElement("div");
  stockControls.className = "ingredient-stock-controls";
  const amountInput = document.createElement("input");
  amountInput.type = "number";
  amountInput.min = "0";
  amountInput.step = "0.001";
  amountInput.placeholder = "Hoeveelheid";
  amountInput.setAttribute("aria-label", "Voorraadhoeveelheid voor " + ingredient.name);

  const setButton = document.createElement("button");
  setButton.className = "secondary-button";
  setButton.type = "button";
  setButton.textContent = "Instellen";
  setButton.onclick = () => adjustStock(ingredient, amountInput, "set", setButton, addButton);

  const addButton = document.createElement("button");
  addButton.className = "secondary-button";
  addButton.type = "button";
  addButton.textContent = "Aanvullen";
  addButton.onclick = () => adjustStock(ingredient, amountInput, "add", setButton, addButton);

  stockControls.appendChild(amountInput);
  stockControls.appendChild(setButton);
  stockControls.appendChild(addButton);

  const options = document.createElement("div");
  options.className = "ingredient-admin-options";
  options.appendChild(importantLabel);
  options.appendChild(stockControls);
  row.appendChild(details);
  row.appendChild(options);
  return row;
}

async function adjustStock(ingredient, input, operation, setButton, addButton) {
  const amount = Number(input.value);
  if (!input.value.trim()
      || !Number.isFinite(amount)
      || (operation === "set" && amount < 0)
      || (operation === "add" && amount <= 0)) {
    document.getElementById("ingredient-list-message").textContent =
      operation === "set"
        ? "Vul een voorraad van nul of hoger in."
        : "Vul een aanvulhoeveelheid groter dan nul in.";
    return;
  }

  setButton.disabled = true;
  addButton.disabled = true;
  try {
    const session = await getOwnerSession();
    const result = await supabaseRequest("/rest/v1/rpc/adjust_ingredient_stock", {
      method: "POST",
      headers: makeJsonHeaders(session),
      body: JSON.stringify({
        p_ingredient_id: Number(ingredient.id),
        p_amount: amount,
        p_operation: operation
      })
    });
    if (!result || typeof result.stock_quantity !== "number") {
      throw new Error("Supabase heeft de voorraadwijziging niet bevestigd.");
    }
    await loadIngredients();
  } catch (error) {
    document.getElementById("ingredient-list-message").textContent =
      "Voorraad aanpassen is mislukt: " + error.message;
  } finally {
    setButton.disabled = false;
    addButton.disabled = false;
  }
}

function validateBarcode(barcode) {
  return /^\d{8,14}$/.test(barcode);
}

async function lookupBarcode() {
  const barcodeInput = document.getElementById("ingredient-barcode");
  const nameInput = document.getElementById("ingredient-name");
  const message = document.getElementById("ingredient-form-message");
  const barcode = barcodeInput.value.trim();
  if (!validateBarcode(barcode)) {
    message.textContent = "Vul een geldige barcode van 8 tot 14 cijfers in.";
    return;
  }

  message.textContent = "Product zoeken bij Open Food Facts...";
  try {
    const response = await fetch(
      "https://world.openfoodfacts.org/api/v2/product/"
        + encodeURIComponent(barcode)
        + ".json?fields=product_name,product_name_en,code"
    );
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error("Open Food Facts stuurde geen geldige productgegevens terug.");
    }
    if (!response.ok) {
      throw new Error("Open Food Facts antwoordde met HTTP " + response.status + ".");
    }
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new Error("Open Food Facts stuurde ongeldige productgegevens terug.");
    }
    const product = result.product;
    const productName = product && (product.product_name || product.product_name_en);
    if (result.status !== 1 || typeof productName !== "string" || !productName.trim()) {
      throw new Error("Deze barcode is niet gevonden. Vul de ingrediëntnaam zelf in.");
    }

    nameInput.value = productName.trim();
    barcodeInput.value = typeof product.code === "string" ? product.code : barcode;
    message.textContent = "Product gevonden. Controleer de naam en sla het ingrediënt op.";
  } catch (error) {
    message.textContent = "Product opzoeken is mislukt: " + error.message;
  }
}

function stopBarcodeScanner(closeDialog = true) {
  scannerSessionId += 1;
  if (scannerControls) {
    scannerControls.stop();
    scannerControls = null;
  }
  const video = document.getElementById("barcode-scanner-video");
  video.pause();
  video.srcObject = null;
  const dialog = document.getElementById("barcode-scanner-dialog");
  if (closeDialog && dialog.open) {
    dialog.close();
  }
}

function loadBarcodeReaderLibrary() {
  if (window.ZXingBrowser) {
    return Promise.resolve(window.ZXingBrowser);
  }
  if (barcodeReaderLibraryPromise) {
    return barcodeReaderLibraryPromise;
  }

  barcodeReaderLibraryPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://unpkg.com/@zxing/browser@0.2.1";
    script.onload = () => {
      if (!window.ZXingBrowser || !window.ZXingBrowser.BrowserMultiFormatReader) {
        barcodeReaderLibraryPromise = null;
        reject(new Error("De barcodescanner kon niet worden geladen."));
        return;
      }
      resolve(window.ZXingBrowser);
    };
    script.onerror = () => {
      barcodeReaderLibraryPromise = null;
      reject(new Error("De barcodescanner kon niet worden opgehaald. Controleer je internetverbinding."));
    };
    document.head.appendChild(script);
  });
  return barcodeReaderLibraryPromise;
}

async function scanWithCamera() {
  const message = document.getElementById("barcode-scanner-message");
  const dialog = document.getElementById("barcode-scanner-dialog");
  if (dialog.open) {
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    message.textContent = "Deze browser kan geen cameratoegang gebruiken. Vul de barcode handmatig in.";
    dialog.showModal();
    return;
  }

  const video = document.getElementById("barcode-scanner-video");
  const sessionId = ++scannerSessionId;
  dialog.showModal();
  message.textContent = "Barcodescanner laden...";
  try {
    const zxing = await loadBarcodeReaderLibrary();
    if (sessionId !== scannerSessionId || !dialog.open) {
      return;
    }

    message.textContent = "Camera starten. Geef toestemming als je browser daarom vraagt.";
    const reader = new zxing.BrowserMultiFormatReader();
    const controls = await reader.decodeFromVideoDevice(
      undefined,
      video,
      (result, error, activeControls) => {
        if (sessionId !== scannerSessionId || !dialog.open) {
          return;
        }
        if (result) {
          scannerControls = activeControls;
          const barcode = result.getText().trim();
          if (!validateBarcode(barcode)) {
            message.textContent = "Er is geen geldige productbarcode gelezen. Richt de camera op een EAN- of UPC-barcode.";
            stopBarcodeScanner(false);
            return;
          }
          document.getElementById("ingredient-barcode").value = barcode;
          stopBarcodeScanner();
          lookupBarcode();
          return;
        }

        if (error
            && error.name !== "NotFoundException"
            && error.name !== "ChecksumException"
            && error.name !== "FormatException") {
          message.textContent = "Barcode lezen is mislukt: " + error.message;
          scannerControls = activeControls;
          stopBarcodeScanner(false);
        }
      }
    );
    if (sessionId !== scannerSessionId || !dialog.open) {
      controls.stop();
      return;
    }
    scannerControls = controls;
    message.textContent = "Richt de camera op de barcode.";
  } catch (error) {
    if (sessionId === scannerSessionId) {
      message.textContent = "Camera starten is mislukt: " + error.message;
    }
  }
}

function updateRecipeIngredientOptions() {
  const selects = document.querySelectorAll(".recipe-ingredient-select");
  selects.forEach((select) => {
    const selectedId = select.value;
    select.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Kies een ingrediënt";
    select.appendChild(placeholder);
    ingredients.forEach((ingredient) => {
      const option = document.createElement("option");
      option.value = String(ingredient.id);
      option.textContent = ingredient.name + " (" + unitLabels[ingredient.unit] + ")";
      select.appendChild(option);
    });
    select.value = selectedId;
  });
}

function addRecipeIngredientRow(ingredientId, quantity) {
  const list = document.getElementById("recipe-ingredient-list");
  const row = document.createElement("div");
  row.className = "recipe-ingredient-row";

  const select = document.createElement("select");
  select.className = "recipe-ingredient-select";
  select.required = true;
  select.setAttribute("aria-label", "Ingrediënt");

  const quantityInput = document.createElement("input");
  quantityInput.type = "number";
  quantityInput.min = "0.001";
  quantityInput.step = "0.001";
  quantityInput.required = true;
  quantityInput.value = quantity === undefined ? "" : String(quantity);
  quantityInput.placeholder = "Hoeveelheid per gerecht";
  quantityInput.setAttribute("aria-label", "Hoeveelheid van ingrediënt per gerecht");

  const removeButton = document.createElement("button");
  removeButton.className = "secondary-button";
  removeButton.type = "button";
  removeButton.textContent = "Verwijderen";
  removeButton.onclick = () => row.remove();

  row.appendChild(select);
  row.appendChild(quantityInput);
  row.appendChild(removeButton);
  list.appendChild(row);
  updateRecipeIngredientOptions();
  if (ingredientId) {
    select.value = String(ingredientId);
  }
}

async function loadDishRecipe() {
  const list = document.getElementById("recipe-ingredient-list");
  const message = document.getElementById("recipe-message");
  const dishId = document.getElementById("recipe-dish-select").value;
  const requestId = ++recipeLoadId;
  const addButton = document.getElementById("add-recipe-ingredient");
  const saveButton = document.getElementById("save-dish-recipe");
  list.replaceChildren();
  message.textContent = "";
  if (!dishId) {
    addButton.disabled = false;
    saveButton.disabled = false;
    return;
  }

  addButton.disabled = true;
  saveButton.disabled = true;
  message.textContent = "Recept laden...";
  try {
    const session = await getOwnerSession();
    const rows = await supabaseRequest(
      dishIngredientsPath + "?select=ingredient_id,quantity&dish_id=eq." + encodeURIComponent(dishId),
      { method: "GET", headers: getHeaders(session.access_token) }
    );
    if (requestId !== recipeLoadId
        || dishId !== document.getElementById("recipe-dish-select").value) {
      return;
    }
    if (!Array.isArray(rows)) {
      throw new Error("Supabase stuurde geen geldig recept terug.");
    }
    rows.forEach((row) => addRecipeIngredientRow(row.ingredient_id, row.quantity));
    message.textContent = rows.length ? "" : "Er zijn nog geen ingrediënten aan dit gerecht gekoppeld.";
  } catch (error) {
    if (requestId === recipeLoadId) {
      message.textContent = "Recept laden is mislukt: " + error.message;
    }
  } finally {
    if (requestId === recipeLoadId) {
      addButton.disabled = false;
      saveButton.disabled = false;
    }
  }
}

async function saveDishRecipe() {
  const message = document.getElementById("recipe-message");
  const dishId = Number(document.getElementById("recipe-dish-select").value);
  const rows = Array.from(document.querySelectorAll(".recipe-ingredient-row"));
  const recipe = rows.map((row) => ({
    ingredient_id: Number(row.querySelector(".recipe-ingredient-select").value),
    quantity: Number(row.querySelector("input").value)
  }));
  if (!Number.isSafeInteger(dishId) || dishId < 1) {
    message.textContent = "Kies eerst een gerecht.";
    return;
  }
  if (recipe.some((item) =>
    !Number.isSafeInteger(item.ingredient_id)
    || item.ingredient_id < 1
    || !Number.isFinite(item.quantity)
    || item.quantity <= 0
  )) {
    message.textContent = "Kies voor elke regel een ingrediënt en een hoeveelheid groter dan nul.";
    return;
  }
  if (new Set(recipe.map((item) => item.ingredient_id)).size !== recipe.length) {
    message.textContent = "Een ingrediënt mag maar één keer in een recept staan.";
    return;
  }

  const button = document.getElementById("save-dish-recipe");
  button.disabled = true;
  message.textContent = "Recept opslaan...";
  try {
    const session = await getOwnerSession();
    const result = await supabaseRequest("/rest/v1/rpc/set_dish_ingredients", {
      method: "POST",
      headers: makeJsonHeaders(session),
      body: JSON.stringify({
        p_dish_id: dishId,
        p_ingredients: recipe
      })
    });
    if (!result || Number(result.dish_id) !== dishId) {
      throw new Error("Supabase heeft het recept niet bevestigd.");
    }
    message.textContent = "Recept opgeslagen.";
  } catch (error) {
    message.textContent = "Recept opslaan is mislukt: " + error.message;
  } finally {
    button.disabled = false;
  }
}

function refreshDishes(getDishes) {
  const select = document.getElementById("recipe-dish-select");
  const selectedId = select.value;
  const dishes = getDishes();
  select.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Kies een gerecht";
  select.appendChild(placeholder);

  dishes.forEach((dish) => {
    const option = document.createElement("option");
    option.value = String(dish.id);
    option.textContent = dish.title;
    select.appendChild(option);
  });
  if (dishes.some((dish) => String(dish.id) === selectedId)) {
    select.value = selectedId;
  } else {
    recipeLoadId += 1;
    document.getElementById("recipe-ingredient-list").replaceChildren();
    document.getElementById("recipe-message").textContent = "";
    document.getElementById("add-recipe-ingredient").disabled = false;
    document.getElementById("save-dish-recipe").disabled = false;
  }
}

export async function setupIngredientManagement(getDishes) {
  const form = document.getElementById("ingredient-form");
  const barcodeLookup = document.getElementById("lookup-ingredient-barcode");
  const barcodeScan = document.getElementById("scan-ingredient-barcode");
  const refreshButton = document.getElementById("refresh-ingredients");
  const recipeDish = document.getElementById("recipe-dish-select");
  const addRecipeButton = document.getElementById("add-recipe-ingredient");
  const saveRecipeButton = document.getElementById("save-dish-recipe");
  const scannerClose = document.getElementById("stop-barcode-scanner");

  form.onsubmit = async (event) => {
    event.preventDefault();
    const message = document.getElementById("ingredient-form-message");
    const formData = new FormData(form);
    const ingredient = {
      name: formData.get("name").trim(),
      barcode: formData.get("barcode").trim() || null,
      unit: formData.get("unit"),
      stock_quantity: Number(formData.get("stock")),
      is_important: formData.get("important") === "on"
    };
    if (ingredient.barcode && !validateBarcode(ingredient.barcode)) {
      message.textContent = "Een barcode moet uit 8 tot 14 cijfers bestaan.";
      return;
    }
    if (!Number.isFinite(ingredient.stock_quantity) || ingredient.stock_quantity < 0) {
      message.textContent = "Vul een voorraad van nul of hoger in.";
      return;
    }

    const button = document.getElementById("save-ingredient");
    button.disabled = true;
    message.textContent = "Ingrediënt opslaan...";
    try {
      const session = await getOwnerSession();
      const headers = makeJsonHeaders(session);
      headers.Prefer = "return=representation";
      const result = await supabaseRequest(ingredientsPath, {
        method: "POST",
        headers: headers,
        body: JSON.stringify(ingredient)
      });
      if (!Array.isArray(result) || result.length !== 1) {
        throw new Error("Supabase heeft het ingrediënt niet bevestigd.");
      }
      form.reset();
      document.getElementById("ingredient-stock").value = "0";
      message.textContent = "Ingrediënt toegevoegd.";
      await loadIngredients();
    } catch (error) {
      message.textContent = "Ingrediënt toevoegen is mislukt: " + error.message;
    } finally {
      button.disabled = false;
    }
  };

  barcodeLookup.onclick = lookupBarcode;
  barcodeScan.onclick = scanWithCamera;
  scannerClose.onclick = stopBarcodeScanner;
  document.getElementById("barcode-scanner-dialog").onclose = stopBarcodeScanner;
  refreshButton.onclick = loadIngredients;
  recipeDish.onchange = loadDishRecipe;
  addRecipeButton.onclick = () => {
    if (!recipeDish.value) {
      document.getElementById("recipe-message").textContent = "Kies eerst een gerecht.";
      return;
    }
    if (!ingredients.length) {
      document.getElementById("recipe-message").textContent =
        "Voeg eerst ingrediënten toe voordat je ze aan een gerecht koppelt.";
      return;
    }
    addRecipeIngredientRow();
    document.getElementById("recipe-message").textContent = "";
  };
  saveRecipeButton.onclick = saveDishRecipe;

  refreshDishes(getDishes);
  await loadIngredients();
  return {
    refreshDishes: () => refreshDishes(getDishes)
  };
}
