import { authRequest, saveSession, updatePassword } from "./supabase.js";

function getPostAuthDestination() {
  const destination = new URLSearchParams(window.location.search).get("next");
  return destination === "checkout.html" || destination === "orders.html"
    ? destination
    : "index.html";
}

function showAuthForm(formId, showTabs) {
  document.querySelectorAll(".account-box .form").forEach((form) => {
    form.classList.toggle("active", form.id === formId);
  });
  document.querySelector(".tabs").hidden = !showTabs;
}

function showLoginForm(message) {
  document.getElementById("login-tab").className = "tab active";
  document.getElementById("signup-tab").className = "tab";
  showAuthForm("login-form", true);
  document.querySelector("#login-form .message").textContent = message || "";
}

function showPasswordButtons() {
  document.querySelectorAll(".show-password").forEach((button) => {
    button.onclick = () => {
      const input = button.previousElementSibling;
      const showing = input.type === "text";
      input.type = showing ? "password" : "text";
      button.setAttribute("aria-label", showing ? "Wachtwoord tonen" : "Wachtwoord verbergen");
    };
  });
}

function setupAuthTabs() {
  const loginTab = document.getElementById("login-tab");
  const signupTab = document.getElementById("signup-tab");
  if (!loginTab || !signupTab) {
    return;
  }

  loginTab.onclick = () => {
    loginTab.className = "tab active";
    signupTab.className = "tab";
    showAuthForm("login-form", true);
  };

  signupTab.onclick = () => {
    signupTab.className = "tab active";
    loginTab.className = "tab";
    showAuthForm("signup-form", true);
  };
}

function setupPasswordResetRequest() {
  const forgotLink = document.getElementById("forgot-password-link");
  const requestForm = document.getElementById("reset-request-form");
  const loginEmail = document.getElementById("login-email");
  const resetEmail = document.getElementById("reset-email");

  forgotLink.onclick = (event) => {
    event.preventDefault();
    resetEmail.value = loginEmail.value;
    document.getElementById("reset-request-message").textContent = "";
    showAuthForm("reset-request-form", false);
  };

  document.getElementById("back-to-login-from-reset").onclick = () => {
    showLoginForm("");
  };

  requestForm.onsubmit = async (event) => {
    event.preventDefault();
    const message = document.getElementById("reset-request-message");
    const button = requestForm.querySelector(".submit-button");
    const redirectTo = window.location.origin + window.location.pathname;

    message.textContent = "Herstellink aanvragen...";
    button.disabled = true;

    try {
      await authRequest(
        "recover?redirect_to=" + encodeURIComponent(redirectTo),
        { email: resetEmail.value.trim() }
      );
      message.textContent = "Als dit e-mailadres bij een account hoort, ontvang je een e-mail met een herstellink.";
    } catch (error) {
      message.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
}

function setupPasswordUpdate() {
  const recoveryParams = new URLSearchParams(window.location.hash.slice(1));
  if (recoveryParams.get("type") !== "recovery") {
    return;
  }

  const accessToken = recoveryParams.get("access_token");
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  showAuthForm("update-password-form", false);

  const form = document.getElementById("update-password-form");
  const message = document.getElementById("update-password-message");
  document.getElementById("request-new-reset-link").onclick = () => {
    document.getElementById("reset-request-message").textContent = "";
    showAuthForm("reset-request-form", false);
  };

  if (!accessToken) {
    message.textContent = "Deze herstellink is ongeldig. Vraag een nieuwe link aan.";
    return;
  }

  form.onsubmit = async (event) => {
    event.preventDefault();
    const password = document.getElementById("new-password").value;
    const confirmPassword = document.getElementById("confirm-new-password").value;
    const button = form.querySelector(".submit-button");

    if (password !== confirmPassword) {
      message.textContent = "De wachtwoorden komen niet overeen.";
      return;
    }

    message.textContent = "Wachtwoord wijzigen...";
    button.disabled = true;

    try {
      await updatePassword(accessToken, password);
      form.reset();
      showLoginForm("Je wachtwoord is gewijzigd. Je kunt nu inloggen.");
    } catch (error) {
      message.textContent = "Wachtwoord wijzigen is mislukt: " + error.message;
    } finally {
      button.disabled = false;
    }
  };
}

function setupSignup() {
  const form = document.getElementById("signup-form");
  if (!form) {
    return;
  }

  form.onsubmit = async (event) => {
    event.preventDefault();
    const message = form.querySelector(".message");
    const button = form.querySelector(".submit-button");
    const data = new FormData(form);

    message.textContent = "Je account wordt aangemaakt...";
    button.disabled = true;

    try {
      const result = await authRequest("signup", {
        email: data.get("email"),
        password: data.get("password"),
        data: { name: data.get("name").trim() }
      });

      if (saveSession(result, false)) {
        window.location.href = getPostAuthDestination();
      } else {
        message.textContent = "Controleer je e-mail om je account te bevestigen.";
      }
    } catch (error) {
      message.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
}

function setupLogin() {
  const form = document.getElementById("login-form");
  if (!form) {
    return;
  }

  form.onsubmit = async (event) => {
    event.preventDefault();
    const message = form.querySelector(".message");
    const button = form.querySelector(".submit-button");
    const data = new FormData(form);

    message.textContent = "Je wordt ingelogd...";
    button.disabled = true;

    try {
      const result = await authRequest("token?grant_type=password", {
        email: data.get("email"),
        password: data.get("password")
      });

      if (!saveSession(result, document.getElementById("remember-me").checked)) {
        throw new Error("Inloggen is niet gelukt. Probeer het opnieuw.");
      }

      window.location.href = getPostAuthDestination();
    } catch (error) {
      message.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
}

setupAuthTabs();
showPasswordButtons();
setupPasswordResetRequest();
setupPasswordUpdate();
setupSignup();
setupLogin();
