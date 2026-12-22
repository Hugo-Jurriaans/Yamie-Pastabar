import { dishesPath, getHeaders, getValidSession, supabaseRequest } from "./supabase.js";
import { formatPrice } from "./dish-utils.js";
import { getCart, clearCart } from "./cart.js";
import { setupLogout, showUserNavigation } from "./navigation.js";
import { getShopStatus } from "./shop.js";

let currentQuote = null;
let cartItems = [];
let shopIsOpen = false;

function getAddressFormValues() {
  const formData = new FormData(document.getElementById("delivery-form"));
  return {
    postcode: String(formData.get("postcode") || "").replace(/\s+/g, "").toUpperCase(),
    houseNumber: String(formData.get("houseNumber") || "").trim(),
    addition: String(formData.get("addition") || "").trim()
  };
}

function getAddressSignature(address) {
  return [address.postcode, address.houseNumber, address.addition.toUpperCase()].join("|");
}

async function requestOrderFunction(session, body) {
  const headers = getHeaders(session.access_token);
  headers["Content-Type"] = "application/json";

  return supabaseRequest("/functions/v1/create-customer-order", {
    method: "POST",
    headers: headers,
    body: JSON.stringify(body)
  });
}

function renderOrderItems(dishes) {
  const itemList = document.getElementById("checkout-items");
  const cartMessage = document.getElementById("checkout-cart-message");
  const totalItems = getCart();
  const dishById = new Map(dishes.map((dish) => [String(dish.id), dish]));

  const missingDish = totalItems.some((item) => !dishById.has(item.dishId));
  if (missingDish) {
    cartMessage.textContent = "Een of meer gerechten zijn niet meer beschikbaar. Pas je winkelmandje aan via het menu.";
    document.getElementById("place-order-button").disabled = true;
    return false;
  }

  cartItems = totalItems.map((item) => ({
    dishId: item.dishId,
    quantity: item.quantity,
    title: dishById.get(item.dishId).title,
    price: Number(dishById.get(item.dishId).price)
  }));

  itemList.replaceChildren();
  cartItems.forEach((item) => {
    const row = document.createElement("div");
    row.className = "checkout-item";

    const name = document.createElement("span");
    name.className = "checkout-item-name";
    name.textContent = item.quantity + " × " + item.title;

    const price = document.createElement("strong");
    price.textContent = formatPrice(item.price * item.quantity);

    row.appendChild(name);
    row.appendChild(price);
    itemList.appendChild(row);
  });

  const subtotal = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  document.getElementById("checkout-subtotal").textContent = formatPrice(subtotal);
  cartMessage.textContent = "";
  return true;
}

function renderDeliveryQuote(quote) {
  currentQuote = {
    ...quote,
    addressSignature: getAddressSignature(getAddressFormValues())
  };
  document.getElementById("delivery-quote-message").textContent =
    quote.address + " · " + (quote.distanceMeters / 1000).toLocaleString("nl-NL", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 2
    }) + " km fietsen";
  document.getElementById("checkout-delivery-fee").textContent = formatPrice(quote.deliveryFee);

  const subtotal = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  document.getElementById("checkout-total").textContent =
    formatPrice(subtotal + Number(quote.deliveryFee));
  document.getElementById("place-order-button").disabled = !shopIsOpen;
}

async function refreshShopStatus() {
  const statusMessage = document.getElementById("checkout-shop-status");

  try {
    const status = await getShopStatus();
    shopIsOpen = status.isOpen === true;
    statusMessage.textContent = status.message
      || (shopIsOpen ? "De winkel is open." : "De winkel is gesloten.");
  } catch (error) {
    shopIsOpen = false;
    statusMessage.textContent = "Winkelstatus controleren is mislukt. Bestellen is tijdelijk niet mogelijk.";
  }

  if (currentQuote) {
    document.getElementById("place-order-button").disabled = !shopIsOpen;
  }
}

function clearDeliveryQuote() {
  currentQuote = null;
  document.getElementById("delivery-quote-message").textContent = "";
  document.getElementById("checkout-delivery-fee").textContent = "Nog niet berekend";
  document.getElementById("checkout-total").textContent = "Nog niet berekend";
  document.getElementById("place-order-button").disabled = true;
}

function setupAddressCheck() {
  const form = document.getElementById("delivery-form");
  const checkButton = document.getElementById("calculate-delivery");
  const message = document.getElementById("delivery-quote-message");
  const orderMessage = document.getElementById("place-order-message");
  const addressFields = form.querySelectorAll("input");

  addressFields.forEach((field) => {
    field.addEventListener("input", () => {
      clearDeliveryQuote();
      orderMessage.textContent = "";
    });
  });

  checkButton.onclick = async () => {
    if (!form.reportValidity()) {
      return;
    }

    const address = getAddressFormValues();
    checkButton.disabled = true;
    message.textContent = "Adres en fietsafstand controleren...";

    try {
      const currentSession = await getValidSession();
      if (!currentSession) {
        window.location.href = "auth.html?next=checkout.html";
        return;
      }

      const quote = await requestOrderFunction(currentSession, {
        action: "quote",
        postcode: address.postcode,
        houseNumber: address.houseNumber,
        addition: address.addition
      });

      renderDeliveryQuote(quote);
      orderMessage.textContent = "";
    } catch (error) {
      clearDeliveryQuote();
      message.textContent = error.message;
    } finally {
      checkButton.disabled = false;
    }
  };

  document.getElementById("place-order-button").onclick = async () => {
    const orderButton = document.getElementById("place-order-button");
    const address = getAddressFormValues();
    if (!currentQuote || currentQuote.addressSignature !== getAddressSignature(address)) {
      clearDeliveryQuote();
      message.textContent = "Controleer eerst opnieuw je bezorgadres.";
      return;
    }

    orderButton.disabled = true;
    orderMessage.textContent = "Bestelling plaatsen...";

    try {
      const currentSession = await getValidSession();
      if (!currentSession) {
        window.location.href = "auth.html?next=checkout.html";
        return;
      }

      const currentShopStatus = await getShopStatus();
      shopIsOpen = currentShopStatus.isOpen === true;
      document.getElementById("checkout-shop-status").textContent =
        currentShopStatus.message || (shopIsOpen ? "De winkel is open." : "De winkel is gesloten.");
      if (!shopIsOpen) {
        orderMessage.textContent = currentShopStatus.message
          || "De winkel is gesloten en neemt momenteel geen bestellingen aan.";
        orderButton.disabled = true;
        return;
      }

      const result = await requestOrderFunction(currentSession, {
        action: "create",
        postcode: address.postcode,
        houseNumber: address.houseNumber,
        addition: address.addition,
        items: cartItems.map((item) => ({
          dishId: item.dishId,
          quantity: item.quantity
        }))
      });

      clearCart();
      document.getElementById("checkout-panel").hidden = true;
      document.getElementById("order-confirmation").hidden = false;
      document.getElementById("order-confirmation-details").textContent =
        "Je ordernummer is " + result.order.id + ". Totaal: " + formatPrice(result.order.total) + ".";
    } catch (error) {
      orderMessage.textContent = "Bestelling plaatsen is mislukt: " + error.message;
      orderButton.disabled = false;
    }
  };

  checkButton.disabled = false;
  setupLogout();
}

async function setupCheckout() {
  const accessMessage = document.getElementById("checkout-access-message");

  try {
    const session = await getValidSession();
    if (!session) {
      accessMessage.textContent = "Log in om je bestelling af te rekenen.";
      document.getElementById("checkout-login-link").hidden = false;
      setupLogout();
      return;
    }

    const cart = getCart();
    if (!cart.length) {
      accessMessage.textContent = "Je winkelmandje is leeg. Kies eerst gerechten uit het menu.";
      document.getElementById("checkout-menu-link").hidden = false;
      await showUserNavigation(session);
      setupLogout();
      return;
    }

    await refreshShopStatus();

    const dishIds = cart.map((item) => item.dishId);
    if (dishIds.some((id) => !/^\d+$/.test(id))) {
      throw new Error("Een gerecht in je winkelmandje heeft een ongeldig nummer.");
    }

    const dishes = await supabaseRequest(
      dishesPath + "?select=id,title,price,isVisible&isVisible=eq.true&id=in.(" + dishIds.map(encodeURIComponent).join(",") + ")",
      { method: "GET", headers: getHeaders(session.access_token) }
    );

    document.getElementById("checkout-panel").hidden = false;
    const hasAvailableItems = renderOrderItems(dishes);
    if (hasAvailableItems) {
      setupAddressCheck();
    }

    accessMessage.hidden = true;
    await showUserNavigation(session);
  } catch (error) {
    accessMessage.hidden = false;
    accessMessage.textContent = "Afrekenen laden is mislukt: " + error.message;
    document.getElementById("checkout-panel").hidden = true;
    setupLogout();
  }
}

setupCheckout();
