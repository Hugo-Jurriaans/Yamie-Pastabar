import { getHeaders, supabaseRequest } from "./supabase.js";
import { formatPrice } from "./dish-utils.js";

const orderStatusLabels = {
  received: "Ontvangen",
  preparing: "In de keuken",
  ready_for_delivery: "Klaar voor bezorger",
  out_for_delivery: "Onderweg",
  delivered: "Bezorgd",
  completed: "Afgerond",
  cancelled: "Geannuleerd"
};

const nextOrderStatuses = {
  Keuken: {
    received: { status: "preparing", label: "In de keuken" },
    preparing: { status: "ready_for_delivery", label: "Klaar" }
  },
  Bezorger: {
    ready_for_delivery: { status: "out_for_delivery", label: "Onderweg" },
    out_for_delivery: { status: "delivered", label: "Bezorgd" },
    delivered: { status: "completed", label: "Bestelling afronden" }
  }
};

function createTextElement(tagName, className, text) {
  const element = document.createElement(tagName);
  element.className = className;
  element.textContent = text;
  return element;
}

function makeOrderCard(order, role, accessToken, setMessage, reloadOrders) {
  const card = document.createElement("article");
  card.className = "order-card";

  const header = document.createElement("header");
  header.className = "order-card-header";
  header.appendChild(createTextElement("h2", "order-card-title", "Bestelling #" + order.id));

  const statusLabel = orderStatusLabels[order.status] || "Onbekende status";
  const status = createTextElement("span", "order-status", statusLabel);
  header.appendChild(status);
  card.appendChild(header);

  const createdAt = new Date(order.created_at);
  if (!Number.isNaN(createdAt.getTime())) {
    card.appendChild(createTextElement(
      "p",
      "order-card-date",
      "Geplaatst op " + createdAt.toLocaleString("nl-NL")
    ));
  }

  if (role === "Bezorger") {
    const fallbackAddress = [
      order.postcode,
      order.house_number,
      order.house_addition
    ].filter((part) => part !== null && part !== undefined && String(part).trim() !== "");
    card.appendChild(createTextElement(
      "p",
      "order-card-address",
      order.delivery_address || fallbackAddress.join(" ")
    ));
    if (Number.isFinite(Number(order.distance_meters))) {
      card.appendChild(createTextElement(
        "p",
        "order-card-distance",
        "Fietsafstand: " + (Number(order.distance_meters) / 1000).toLocaleString("nl-NL", {
          minimumFractionDigits: 1,
          maximumFractionDigits: 2
        }) + " km"
      ));
    }
  }

  const itemList = document.createElement("ul");
  itemList.className = "order-card-items";
  (Array.isArray(order.items) ? order.items : []).forEach((item) => {
    const line = createTextElement(
      "li",
      "",
      item.quantity + " × " + item.dish_title + " — " + formatPrice(Number(item.unit_price) * Number(item.quantity))
    );
    itemList.appendChild(line);
  });
  card.appendChild(itemList);

  const totals = document.createElement("p");
  totals.className = "order-card-total";
  totals.textContent = "Totaal: " + formatPrice(order.total);
  card.appendChild(totals);

  const transition = nextOrderStatuses[role][order.status];
  if (transition) {
    const button = document.createElement("button");
    button.className = "order-action-button";
    button.type = "button";
    button.textContent = transition.label;
    button.onclick = async () => {
      button.disabled = true;
      setMessage("Bestelling #" + order.id + " bijwerken...");

      try {
        await supabaseRequest("/functions/v1/manage-orders", {
          method: "POST",
          headers: {
            ...getHeaders(accessToken),
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            action: "update-status",
            orderId: Number(order.id),
            status: transition.status
          })
        });
        await reloadOrders();
      } catch (error) {
        setMessage("Status wijzigen is mislukt: " + error.message);
        button.disabled = false;
      }
    };
    card.appendChild(button);
  }

  return card;
}

export function setupOrderDashboard(session, role) {
  const message = document.getElementById("orders-message");
  const list = document.getElementById("orders-list");
  const emptyMessage = document.getElementById("orders-empty");
  const refreshButton = document.getElementById("refresh-orders");
  let loading = false;

  function setMessage(text) {
    message.textContent = text;
  }

  async function loadOrders() {
    if (loading) {
      return;
    }

    loading = true;
    refreshButton.disabled = true;
    try {
      const result = await supabaseRequest("/functions/v1/manage-orders", {
        method: "POST",
        headers: {
          ...getHeaders(session.access_token),
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ action: "list" })
      });

      if (!Array.isArray(result.orders)) {
        throw new Error("Supabase stuurde een ongeldige bestellingenlijst terug.");
      }

      list.replaceChildren();
      result.orders.forEach((order) => {
        list.appendChild(makeOrderCard(order, role, session.access_token, setMessage, loadOrders));
      });
      emptyMessage.hidden = result.orders.length > 0;
      setMessage("");
    } catch (error) {
      setMessage("Bestellingen laden is mislukt: " + error.message);
    } finally {
      refreshButton.disabled = false;
      loading = false;
    }
  }

  refreshButton.onclick = loadOrders;
  loadOrders();
  window.setInterval(() => {
    if (document.visibilityState === "visible") {
      loadOrders();
    }
  }, 15000);
}
