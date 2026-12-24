import { authRequest, clearSavedSession, getValidSession, isOwner, readSavedSession } from "./supabase.js";
import { getEmployeeByUserId } from "./employees.js";

export async function showUserNavigation(session) {
  const userName = document.getElementById("user-name");
  const loginLink = document.getElementById("login-link");
  const ordersLink = document.getElementById("orders-link");
  const adminLink = document.getElementById("admin-link");
  const deliveryLink = document.getElementById("delivery-link");
  const kitchenLink = document.getElementById("kitchen-link");
  const rosterLink = document.getElementById("roster-link");
  const rosterManagementLink = document.getElementById("roster-management-link");
  const logoutButton = document.getElementById("logout-button");

  if (!userName) {
    return;
  }

  const metadataName = session.user.user_metadata && session.user.user_metadata.name;
  userName.textContent = metadataName || session.user.email;
  userName.hidden = false;

  if (loginLink) {
    loginLink.hidden = true;
  }
  if (ordersLink) {
    ordersLink.hidden = false;
  }
  if (adminLink) {
    adminLink.hidden = !isOwner(session.user);
  }
  if (rosterLink) {
    rosterLink.hidden = true;
  }
  if (rosterManagementLink) {
    rosterManagementLink.hidden = !isOwner(session.user);
  }

  if (deliveryLink) {
    deliveryLink.hidden = true;
  }
  if (kitchenLink) {
    kitchenLink.hidden = true;
  }
  if (logoutButton) {
    logoutButton.hidden = false;
  }

  let employee = null;
  if (!isOwner(session.user)) {
    employee = await getEmployeeByUserId(session.user.id, session.access_token);
    if (employee) {
      userName.textContent = employee.name || employee.email;
      if (deliveryLink) {
        deliveryLink.hidden = employee.role !== "Bezorger";
      }
      if (kitchenLink) {
        kitchenLink.hidden = employee.role !== "Keuken";
      }
      if (rosterLink) {
        rosterLink.hidden = false;
      }
    }
  }

  return employee;
}

export function clearUserNavigation() {
  const userName = document.getElementById("user-name");
  const loginLink = document.getElementById("login-link");
  const ordersLink = document.getElementById("orders-link");
  const adminLink = document.getElementById("admin-link");
  const deliveryLink = document.getElementById("delivery-link");
  const kitchenLink = document.getElementById("kitchen-link");
  const rosterLink = document.getElementById("roster-link");
  const rosterManagementLink = document.getElementById("roster-management-link");
  const logoutButton = document.getElementById("logout-button");

  if (userName) {
    userName.textContent = "";
    userName.hidden = true;
  }
  if (loginLink) {
    loginLink.hidden = false;
  }
  if (ordersLink) {
    ordersLink.hidden = true;
  }
  if (adminLink) {
    adminLink.hidden = true;
  }
  if (deliveryLink) {
    deliveryLink.hidden = true;
  }
  if (kitchenLink) {
    kitchenLink.hidden = true;
  }
  if (rosterLink) {
    rosterLink.hidden = true;
  }
  if (rosterManagementLink) {
    rosterManagementLink.hidden = true;
  }
  if (logoutButton) {
    logoutButton.hidden = true;
  }
}

export async function showLoggedInUser() {
  if (!document.getElementById("user-name")) {
    return;
  }

  clearUserNavigation();

  try {
    const session = await getValidSession();
    if (session) {
      await showUserNavigation(session);
    }
  } catch (error) {
    console.error("Navigatiegegevens laden is mislukt:", error);
  }
}

export function setupLogout() {
  const button = document.getElementById("logout-button");
  if (!button) {
    return;
  }

  button.onclick = async () => {
    const saved = readSavedSession();

    if (saved) {
      try {
        await authRequest("logout", null, saved.session.access_token);
      } catch (error) {
        console.error("Supabase-uitloggen is mislukt:", error);
      }
    }

    clearSavedSession();
    window.location.href = "index.html";
  };
}
