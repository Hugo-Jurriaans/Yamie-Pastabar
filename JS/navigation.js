import { authRequest, clearSavedSession, getValidSession, isOwner, readSavedSession } from "./supabase.js";

export function showUserNavigation(session) {
  const userName = document.getElementById("user-name");
  const loginLink = document.getElementById("login-link");
  const adminLink = document.getElementById("admin-link");
  const logoutButton = document.getElementById("logout-button");

  if (!userName) {
    return;
  }

  const name = session.user.user_metadata && session.user.user_metadata.name;
  userName.textContent = name || session.user.email;
  userName.hidden = false;

  if (loginLink) {
    loginLink.hidden = true;
  }
  if (adminLink) {
    adminLink.hidden = !isOwner(session.user);
  }
  if (logoutButton) {
    logoutButton.hidden = false;
  }
}

export function clearUserNavigation() {
  const userName = document.getElementById("user-name");
  const loginLink = document.getElementById("login-link");
  const adminLink = document.getElementById("admin-link");
  const logoutButton = document.getElementById("logout-button");

  if (userName) {
    userName.textContent = "";
    userName.hidden = true;
  }
  if (loginLink) {
    loginLink.hidden = false;
  }
  if (adminLink) {
    adminLink.hidden = true;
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
      showUserNavigation(session);
    }
  } catch (error) {
    console.error("Supabase-sessie controleren is mislukt:", error);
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
