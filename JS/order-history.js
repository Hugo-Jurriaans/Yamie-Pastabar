import { dishesPath, getHeaders, getValidSession, supabaseRequest } from "./supabase.js";
import { formatPrice } from "./dish-utils.js";
import { getCart, saveCart } from "./cart.js";
import { setupLogout, showUserNavigation } from "./navigation.js";

const orderItemsPath = "/rest/v1/OrderItems";
const orderStatusLabels = {
  received: "Ontvangen",
  preparing: "In de keuken",
  ready_for_delivery: "Klaar voor bezorger",
  out_for_delivery: "Onderweg",
  delivered: "Bezorgd",
  completed: "Afgerond",
  cancelled: "Geannuleerd"
};

function createTextElement(tagName, className, text) {
  const element = document.createElement(tagName);
  element.className = className;
  element.textContent = text;
  return element;
}

function makeOrderCard(order) {
  const card = document.createElement("article");
  card.className = "order-card";

  const header = document.createElement("header");
  header.className = "order-card-header";
  header.appendChild(createTextElement("h2", "order-card-title", "Bestelling #" + order.id));
  header.appendChild(createTextElement(
    "span",
    "order-status",
    orderStatusLabels[order.status] || "Onbekende status"
  ));
  card.appendChild(header);

  const createdAt = new Date(order.created_at);
  if (!Number.isNaN(createdAt.getTime())) {
    card.appendChild(createTextElement(
      "p",
      "order-card-date",
      "Geplaatst op " + createdAt.toLocaleString("nl-NL")
    ));
  }

  card.appendChild(createTextElement("p", "order-card-address", order.delivery_address));

  const itemList = document.createElement("ul");
  itemList.className = "order-card-items";
  order.items.forEach((item) => {
    itemList.appendChild(createTextElement(
      "li",
      "",
      item.quantity + " × " + item.dish_title + " — "
        + formatPrice(Number(item.unit_price) * Number(item.quantity))
    ));
  });
  card.appendChild(itemList);

  const totals = document.createElement("p");
  totals.className = "order-card-total";
  totals.textContent = "Subtotaal " + formatPrice(order.subtotal)
    + " · Bezorgkosten " + formatPrice(order.delivery_fee)
    + " · Totaal " + formatPrice(order.total);
  card.appendChild(totals);

  const reorderButton = document.createElement("button");
  reorderButton.className = "reorder-button";
  reorderButton.type = "button";
  reorderButton.textContent = "Bestel opnieuw";

  const message = createTextElement("p", "reorder-message", "");
  const checkoutLink = document.createElement("a");
  checkoutLink.className = "reorder-checkout-link";
  checkoutLink.href = "index.html";
  checkoutLink.textContent = "Bekijk je winkelmandje";
  checkoutLink.hidden = true;
  let addedToCart = false;

  reorderButton.onclick = async () => {
    reorderButton.disabled = true;
    message.textContent = "Gerechten controleren...";
    checkoutLink.hidden = true;

    try {
      const currentSession = await getValidSession();
      if (!currentSession) {
        window.location.href = "auth.html?next=orders.html";
        return;
      }

      const requestedItems = order.items.filter((item) =>
        /^\d+$/.test(String(item.dish_id))
        && Number.isInteger(Number(item.quantity))
        && Number(item.quantity) > 0
      );
      if (requestedItems.length === 0) {
        throw new Error("Deze bestelling bevat geen opnieuw te bestellen gerechten.");
      }

      const dishIds = Array.from(new Set(requestedItems.map((item) => String(item.dish_id))));
      const dishes = await supabaseRequest(
        dishesPath + "?select=id,title,price&isVisible=eq.true&id=in.("
          + dishIds.map(encodeURIComponent).join(",") + ")",
        { method: "GET", headers: getHeaders(currentSession.access_token) }
      );
      const dishById = new Map(dishes.map((dish) => [String(dish.id), dish]));
      const cartById = new Map(getCart().map((item) => [item.dishId, item]));
      let unavailableCount = 0;

      requestedItems.forEach((item) => {
        const dishId = String(item.dish_id);
        const dish = dishById.get(dishId);
        if (!dish) {
          unavailableCount += 1;
          return;
        }

        const existing = cartById.get(dishId);
        const quantity = (existing ? existing.quantity : 0) + Number(item.quantity);
        if (quantity > 99) {
          throw new Error("Je kunt maximaal 99 van hetzelfde gerecht in je winkelmandje hebben.");
        }

        cartById.set(dishId, {
          dishId: dishId,
          title: dish.title,
          price: Number(dish.price),
          quantity: quantity
        });
      });

      const cart = Array.from(cartById.values());
      if (unavailableCount === requestedItems.length) {
        throw new Error("Geen van de gerechten uit deze bestelling staat nog op het menu.");
      }

      saveCart(cart);
      message.textContent = unavailableCount > 0
        ? "Beschikbare gerechten zijn toegevoegd. " + unavailableCount + " niet-beschikbare gerecht(en) zijn overgeslagen."
        : "De gerechten zijn toegevoegd aan je winkelmandje.";
      checkoutLink.hidden = false;
      reorderButton.textContent = "Toegevoegd";
      addedToCart = true;
    } catch (error) {
      message.textContent = "Opnieuw bestellen is mislukt: " + error.message;
    } finally {
      reorderButton.disabled = addedToCart;
    }
  };

  card.appendChild(reorderButton);
  card.appendChild(message);
  card.appendChild(checkoutLink);
  return card;
}

async function loadOrderHistory(session) {
  const orders = await supabaseRequest(
    "/rest/v1/Orders?select=id,created_at,status,delivery_address,subtotal,delivery_fee,total"
      + "&user_id=eq." + encodeURIComponent(session.user.id)
      + "&order=created_at.desc",
    { method: "GET", headers: getHeaders(session.access_token) }
  );
  if (!Array.isArray(orders)) {
    throw new Error("Supabase stuurde een ongeldige bestellingenlijst terug.");
  }
  if (orders.length === 0) {
    return [];
  }

  const orderIds = orders.map((order) => String(order.id));
  const items = await supabaseRequest(
    orderItemsPath + "?select=order_id,dish_id,dish_title,unit_price,quantity"
      + "&order_id=in.(" + orderIds.map(encodeURIComponent).join(",") + ")",
    { method: "GET", headers: getHeaders(session.access_token) }
  );
  if (!Array.isArray(items)) {
    throw new Error("Supabase stuurde ongeldige bestelregels terug.");
  }

  return orders.map((order) => ({
    ...order,
    items: items.filter((item) => String(item.order_id) === String(order.id))
  }));
}

async function setupOrderHistory() {
  const accessMessage = document.getElementById("orders-access-message");
  const loginLink = document.getElementById("orders-login-link");
  const panel = document.getElementById("orders-panel");
  const message = document.getElementById("orders-message");
  const list = document.getElementById("orders-list");
  const emptyMessage = document.getElementById("orders-empty");
  const refreshButton = document.getElementById("refresh-orders");

  setupLogout();

  try {
    const session = await getValidSession();
    if (!session) {
      accessMessage.textContent = "Log in om je eerdere bestellingen te bekijken.";
      loginLink.hidden = false;
      return;
    }

    await showUserNavigation(session);
    panel.hidden = false;
    accessMessage.hidden = true;
    let loading = false;

    async function refreshHistory() {
      if (loading) {
        return;
      }

      loading = true;
      refreshButton.disabled = true;
      message.textContent = "Bestellingen laden...";
      try {
        const orders = await loadOrderHistory(session);
        list.replaceChildren();
        orders.forEach((order) => list.appendChild(makeOrderCard(order)));
        emptyMessage.hidden = orders.length > 0;
        message.textContent = "";
      } catch (error) {
        message.textContent = "Bestellingen laden is mislukt: " + error.message;
      } finally {
        refreshButton.disabled = false;
        loading = false;
      }
    }

    refreshButton.onclick = refreshHistory;
    await refreshHistory();
  } catch (error) {
    accessMessage.hidden = false;
    accessMessage.textContent = "Bestelgeschiedenis laden is mislukt: " + error.message;
    panel.hidden = true;
  }
}

setupOrderHistory();
