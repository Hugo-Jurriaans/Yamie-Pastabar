import { dishesPath, getHeaders, getValidSession, supabaseRequest } from "./supabase.js";
import { formatPrice, safeImageLink } from "./dish-utils.js";
import { setupLogout, showLoggedInUser } from "./navigation.js";
import { getCart, saveCart } from "./cart.js";
import { getShopStatus } from "./shop.js";

let shopIsOpen = false;
let menuDishes = [];

function cartHasUnavailableDish() {
  const unavailableIds = new Set(
    menuDishes
      .filter((dish) => !dish.stockAvailable)
      .map((dish) => String(dish.id))
  );
  return getCart().some((item) => unavailableIds.has(item.dishId));
}

function updateCartAvailabilityMessage() {
  const cartMessage = document.getElementById("cart-message");
  if (cartHasUnavailableDish()) {
    cartMessage.textContent = "Verwijder tijdelijk niet beschikbare gerechten uit je bestelling om verder te gaan.";
  } else if (cartMessage.textContent.startsWith("Verwijder tijdelijk niet beschikbare gerechten")) {
    cartMessage.textContent = "";
  }
}

async function getStockStatus() {
  const result = await supabaseRequest("/rest/v1/rpc/get_menu_stock_status", {
    method: "POST",
    headers: {
      ...getHeaders(),
      "Content-Type": "application/json"
    },
    body: "{}"
  });
  if (!Array.isArray(result)
      || result.some((item) =>
        !item
        || typeof item.dish_id !== "string"
        || typeof item.is_available !== "boolean"
      )) {
    throw new Error("De ingrediëntenvoorraad kon niet worden gecontroleerd.");
  }
  return new Map(result.map((item) => [item.dish_id, item.is_available]));
}

async function refreshMenuStockStatus() {
  const stockStatus = await getStockStatus();
  menuDishes.forEach((dish) => {
    const isAvailable = stockStatus.get(String(dish.id));
    if (typeof isAvailable !== "boolean") {
      throw new Error("Voor een gerecht ontbreekt de voorraadstatus.");
    }

    dish.stockAvailable = isAvailable;
    const card = document.querySelector('[data-dish-id="' + String(dish.id) + '"]');
    if (!card) {
      return;
    }
    const stockMessage = card.querySelector(".dish-stock-status");
    const addButton = card.querySelector(".add-to-cart");
    stockMessage.hidden = isAvailable;
    addButton.dataset.stockAvailable = String(isAvailable);
  });
  updateShopStatus();
}

function updateShopStatus() {
  const statusMessage = document.getElementById("shop-status-message");
  const checkoutButton = document.getElementById("checkout-button");
  const addButtons = document.querySelectorAll(".add-to-cart");

  addButtons.forEach((button) => {
    button.disabled = !shopIsOpen || button.dataset.stockAvailable !== "true";
  });
  checkoutButton.disabled = !shopIsOpen || getCart().length === 0 || cartHasUnavailableDish();
  updateCartAvailabilityMessage();
  statusMessage.textContent = shopIsOpen
    ? "We zijn momenteel geopend en nemen bestellingen aan."
    : "We zijn momenteel gesloten. Je kunt bestellen tijdens de openingstijden.";
}

async function refreshShopStatus() {
  const statusMessage = document.getElementById("shop-status-message");
  statusMessage.textContent = "Openingstijden controleren...";

  try {
    const status = await getShopStatus();
    shopIsOpen = status.isOpen;
    updateShopStatus();
    if (status.isDateClosed) {
      statusMessage.textContent = "De winkel is op deze datum gesloten"
        + (status.closureReason ? ": " + status.closureReason : ".");
    }
  } catch {
    shopIsOpen = false;
    updateShopStatus();
    statusMessage.textContent = "Openingstijden konden niet worden gecontroleerd. Bestellen is tijdelijk niet mogelijk.";
  }
}

function makeDishCard(dish) {
  const card = document.createElement("article");
  card.className = "dish-card";
  card.dataset.dishId = String(dish.id);

  const imageBox = document.createElement("div");
  imageBox.className = "dish-image";
  const imageUrl = safeImageLink(dish.imageLink);

  if (imageUrl) {
    const image = document.createElement("img");
    image.src = imageUrl;
    image.alt = dish.title;
    imageBox.appendChild(image);
  }

  const info = document.createElement("div");
  info.className = "dish-info";

  const title = document.createElement("h2");
  title.textContent = dish.title;

  const description = document.createElement("p");
  description.textContent = dish.description;

  const price = document.createElement("strong");
  price.textContent = formatPrice(dish.price);

  const stockMessage = document.createElement("p");
  stockMessage.className = "dish-stock-status";
  stockMessage.textContent = "Tijdelijk niet beschikbaar: een belangrijk ingrediënt is niet op voorraad.";
  stockMessage.hidden = dish.stockAvailable;

  const addButton = document.createElement("button");
  addButton.className = "add-to-cart";
  addButton.type = "button";
  addButton.textContent = "Voeg toe";
  addButton.dataset.stockAvailable = String(dish.stockAvailable);
  addButton.onclick = () => addDishToCart(dish);

  info.appendChild(title);
  info.appendChild(description);
  info.appendChild(price);
  info.appendChild(stockMessage);
  info.appendChild(addButton);
  card.appendChild(imageBox);
  card.appendChild(info);
  return card;
}

function addDishToCart(dish) {
  if (!shopIsOpen) {
    document.getElementById("cart-message").textContent = "Bestellen is alleen mogelijk tijdens de openingstijden.";
    return;
  }
  if (!dish.stockAvailable) {
    document.getElementById("cart-message").textContent =
      "Dit gerecht kan tijdelijk niet worden besteld omdat een belangrijk ingrediënt op is.";
    return;
  }

  const cart = getCart();
  const cartItem = cart.find((item) => item.dishId === String(dish.id));

  if (cartItem && cartItem.quantity >= 99) {
    document.getElementById("cart-message").textContent = "Je kunt maximaal 99 van hetzelfde gerecht bestellen.";
    return;
  }

  if (cartItem) {
    cartItem.quantity += 1;
    cartItem.title = dish.title;
    cartItem.price = Number(dish.price);
  } else {
    cart.push({
      dishId: String(dish.id),
      title: dish.title,
      price: Number(dish.price),
      quantity: 1
    });
  }

  saveCart(cart);
  renderCart();
  updateCartAvailabilityMessage();
}

function changeDishQuantity(dishId, change) {
  const cart = getCart();
  const cartItem = cart.find((item) => item.dishId === dishId);
  if (!cartItem) {
    return;
  }

  cartItem.quantity += change;
  const updatedCart = cart.filter((item) => item.quantity > 0);
  saveCart(updatedCart);
  renderCart();
}

function makeCartItem(cartItem) {
  const row = document.createElement("article");
  row.className = "cart-item";

  const details = document.createElement("div");
  details.className = "cart-item-details";

  const title = document.createElement("h3");
  title.textContent = cartItem.title;

  const unitPrice = document.createElement("p");
  unitPrice.textContent = formatPrice(cartItem.price) + " per stuk";

  const controls = document.createElement("div");
  controls.className = "cart-item-controls";
  controls.setAttribute("aria-label", "Aantal " + cartItem.title);

  const decreaseButton = document.createElement("button");
  decreaseButton.className = "cart-quantity-button";
  decreaseButton.type = "button";
  decreaseButton.textContent = "−";
  decreaseButton.setAttribute("aria-label", "Verlaag aantal " + cartItem.title);
  decreaseButton.onclick = () => changeDishQuantity(cartItem.dishId, -1);

  const quantity = document.createElement("span");
  quantity.className = "cart-quantity";
  quantity.textContent = String(cartItem.quantity);

  const increaseButton = document.createElement("button");
  increaseButton.className = "cart-quantity-button";
  increaseButton.type = "button";
  increaseButton.textContent = "+";
  increaseButton.setAttribute("aria-label", "Verhoog aantal " + cartItem.title);
  increaseButton.disabled = cartItem.quantity >= 99;
  increaseButton.onclick = () => changeDishQuantity(cartItem.dishId, 1);

  const lineTotal = document.createElement("strong");
  lineTotal.className = "cart-item-line-total";
  lineTotal.textContent = formatPrice(cartItem.price * cartItem.quantity);

  details.appendChild(title);
  details.appendChild(unitPrice);
  controls.appendChild(decreaseButton);
  controls.appendChild(quantity);
  controls.appendChild(increaseButton);
  row.appendChild(details);
  row.appendChild(controls);
  row.appendChild(lineTotal);
  return row;
}

function renderCart() {
  const cart = getCart();
  const list = document.getElementById("cart-list");
  const emptyMessage = document.getElementById("cart-empty-message");
  const total = document.getElementById("cart-total");
  const checkoutButton = document.getElementById("checkout-button");

  list.replaceChildren();
  cart.forEach((item) => {
    list.appendChild(makeCartItem(item));
  });

  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  emptyMessage.hidden = cart.length > 0;
  total.textContent = formatPrice(subtotal);
  checkoutButton.disabled = cart.length === 0 || !shopIsOpen || cartHasUnavailableDish();
  updateCartAvailabilityMessage();
}

function refreshCartFromMenu(dishes) {
  const dishById = new Map(dishes.map((dish) => [String(dish.id), dish]));
  const cart = getCart();
  cart.forEach((item) => {
    const dish = dishById.get(item.dishId);
    if (dish) {
      item.title = dish.title;
      item.price = Number(dish.price);
    }
  });
  saveCart(cart);
}

export async function loadMenuDishes() {
  const grid = document.querySelector(".menu-grid");
  const message = document.getElementById("menu-message");
  if (!grid) {
    return;
  }

  grid.replaceChildren();
  message.textContent = "Menu wordt geladen...";

  try {
    const headers = getHeaders();
    const stockStatus = await getStockStatus();
    const dishes = await supabaseRequest(
      dishesPath + "?select=id,title,description,price,imageLink,isVisible&isVisible=eq.true&order=title.asc",
      { method: "GET", headers: headers }
    );
    if (dishes.some((dish) => typeof stockStatus.get(String(dish.id)) !== "boolean")) {
      throw new Error("Voor een gerecht ontbreekt de voorraadstatus.");
    }
    menuDishes = dishes.map((dish) => ({
      ...dish,
      stockAvailable: stockStatus.get(String(dish.id))
    }));
    refreshCartFromMenu(dishes);
    if (!dishes.length) {
      message.textContent = "Er staan nog geen gerechten op het menu.";
      renderCart();
      return;
    }

    menuDishes.forEach((dish) => {
      grid.appendChild(makeDishCard(dish));
    });
    message.textContent = "";
    updateShopStatus();
    renderCart();
  } catch (error) {
    message.textContent = "Het menu kon niet worden geladen: " + error.message;
  }
}

document.getElementById("checkout-button").onclick = async () => {
  const message = document.getElementById("cart-message");
  message.textContent = "";

  try {
    await refreshShopStatus();
    if (!shopIsOpen) {
      message.textContent = "Bestellen is alleen mogelijk tijdens de openingstijden.";
      return;
    }

    const session = await getValidSession();
    if (!session) {
      window.location.href = "auth.html?next=checkout.html";
      return;
    }

    window.location.href = "checkout.html";
  } catch (error) {
    message.textContent = "Je sessie kon niet worden gecontroleerd: " + error.message;
  }
};

setupLogout();
showLoggedInUser();
renderCart();
loadMenuDishes();
refreshShopStatus();
window.setInterval(refreshShopStatus, 60 * 1000);
window.setInterval(() => {
  refreshMenuStockStatus().catch((error) => {
    document.getElementById("menu-message").textContent =
      "De voorraadstatus kon niet worden vernieuwd: " + error.message;
  });
}, 60 * 1000);
