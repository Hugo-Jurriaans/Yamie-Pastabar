import { dishesPath, getHeaders, getValidSession, isOwner, supabaseRequest } from "./supabase.js";
import { formatPrice, isSafeDishImage, safeImageLink } from "./dish-utils.js";
import { clearUserNavigation, setupLogout, showUserNavigation } from "./navigation.js";

function makeAdminDish(dish) {
  const row = document.createElement("article");
  row.className = "dish-admin-item";

  const image = document.createElement("img");
  image.src = safeImageLink(dish.imageLink) || "../MEDIA/IMAGES/Signup-Image.jpg";
  image.alt = dish.title;

  const details = document.createElement("div");
  details.className = "dish-admin-details";

  const title = document.createElement("h3");
  title.textContent = dish.title;

  const description = document.createElement("p");
  description.textContent = dish.description;

  const price = document.createElement("strong");
  price.textContent = formatPrice(dish.price);

  const visibilityLabel = document.createElement("label");
  visibilityLabel.className = "visibility-toggle";

  const visibilityText = document.createElement("span");
  visibilityText.className = "visibility-toggle-label";
  visibilityText.textContent = "Op menu";

  const visibilityInput = document.createElement("input");
  visibilityInput.className = "visibility-toggle-input";
  visibilityInput.type = "checkbox";
  visibilityInput.checked = dish.isVisible !== false;
  visibilityInput.setAttribute("aria-label", "Toon " + dish.title + " op het menu");

  const visibilitySlider = document.createElement("span");
  visibilitySlider.className = "visibility-toggle-slider";
  visibilitySlider.setAttribute("aria-hidden", "true");

  const visibilityStatus = document.createElement("span");
  visibilityStatus.className = "visibility-status";
  visibilityStatus.textContent = visibilityInput.checked ? "Zichtbaar" : "Verborgen";

  visibilityInput.onchange = async () => {
    const isVisible = visibilityInput.checked;
    visibilityInput.disabled = true;
    visibilityStatus.textContent = "Opslaan...";

    try {
      const session = await getValidSession();
      if (!session || !isOwner(session.user)) {
        throw new Error("Je Owner-sessie ontbreekt. Log opnieuw in.");
      }

      const headers = getHeaders(session.access_token);
      headers["Content-Type"] = "application/json";
      headers.Prefer = "return=representation";

      const updatedDishes = await supabaseRequest(
        dishesPath + "?id=eq." + encodeURIComponent(dish.id),
        {
          method: "PATCH",
          headers: headers,
          body: JSON.stringify({ isVisible: isVisible })
        }
      );

      if (!Array.isArray(updatedDishes) || updatedDishes.length !== 1) {
        throw new Error("De zichtbaarheid van dit gerecht kon niet worden bijgewerkt.");
      }

      dish.isVisible = isVisible;
      visibilityStatus.textContent = isVisible ? "Zichtbaar" : "Verborgen";
    } catch (error) {
      visibilityInput.checked = dish.isVisible !== false;
      visibilityStatus.textContent = "Wijziging mislukt";
      document.getElementById("dish-list-message").textContent = error.message;
    } finally {
      visibilityInput.disabled = false;
    }
  };

  visibilityLabel.appendChild(visibilityText);
  visibilityLabel.appendChild(visibilityInput);
  visibilityLabel.appendChild(visibilitySlider);

  details.appendChild(title);
  details.appendChild(description);
  details.appendChild(price);

  const actions = document.createElement("div");
  actions.className = "dish-admin-actions";

  const editButton = document.createElement("button");
  editButton.type = "button";
  editButton.textContent = "Bewerken";
  editButton.onclick = () => {
    document.getElementById("dish-id").value = dish.id;
    document.getElementById("dish-title").value = dish.title;
    document.getElementById("dish-description").value = dish.description;
    document.getElementById("dish-price").value = dish.price;
    document.getElementById("dish-image").value = dish.imageLink || "";
    document.getElementById("dish-form-title").textContent = "Gerecht bewerken";
    document.getElementById("cancel-edit").hidden = false;
    window.scrollTo(0, 0);
  };

  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.textContent = "Verwijderen";
  deleteButton.onclick = async () => {
    if (!window.confirm("Weet je zeker dat je dit gerecht wilt verwijderen?")) {
      return;
    }

    try {
      const currentSession = await getValidSession();
      if (!currentSession) {
        throw new Error("Je sessie is verlopen. Log opnieuw in.");
      }

      await supabaseRequest(
        dishesPath + "?id=eq." + encodeURIComponent(dish.id),
        {
          method: "DELETE",
          headers: getHeaders(currentSession.access_token)
        }
      );
      await loadAdminDishes();
    } catch (error) {
      document.getElementById("dish-list-message").textContent = error.message;
    }
  };

  actions.appendChild(visibilityLabel);
  actions.appendChild(visibilityStatus);
  actions.appendChild(editButton);
  actions.appendChild(deleteButton);
  row.appendChild(image);
  row.appendChild(details);
  row.appendChild(actions);
  return row;
}

async function loadAdminDishes() {
  const list = document.getElementById("dish-list");
  const message = document.getElementById("dish-list-message");

  message.textContent = "Gerechten laden...";
  list.replaceChildren();

  try {
    const session = await getValidSession();
    if (!session) {
      throw new Error("Je sessie is verlopen. Log opnieuw in.");
    }

    const dishes = await supabaseRequest(
      dishesPath + "?select=id,title,description,price,imageLink,isVisible&order=title.asc",
      { method: "GET", headers: getHeaders(session.access_token) }
    );

    dishes.forEach((dish) => {
      list.appendChild(makeAdminDish(dish));
    });
    message.textContent = dishes.length ? "" : "Er zijn nog geen gerechten.";
  } catch (error) {
    message.textContent = "Gerechten laden is mislukt: " + error.message;
  }
}

function setupDishForm() {
  const form = document.getElementById("dish-form");
  if (!form) {
    return;
  }

  const message = document.getElementById("dish-form-message");
  const cancelButton = document.getElementById("cancel-edit");

  cancelButton.onclick = () => {
    form.reset();
    document.getElementById("dish-id").value = "";
    document.getElementById("dish-form-title").textContent = "Nieuw gerecht";
    cancelButton.hidden = true;
    message.textContent = "";
  };

  form.onsubmit = async (event) => {
    event.preventDefault();

    const id = document.getElementById("dish-id").value;
    const title = document.getElementById("dish-title").value.trim();
    const description = document.getElementById("dish-description").value.trim();
    const price = Number(document.getElementById("dish-price").value);
    const imageLink = document.getElementById("dish-image").value.trim();
    const button = form.querySelector(".submit-button");

    if (!isSafeDishImage(imageLink)) {
      message.textContent = "Gebruik een https/http-link of een pad in MEDIA/IMAGES.";
      return;
    }

    if (!Number.isFinite(price) || price < 0) {
      message.textContent = "Vul een geldige prijs in.";
      return;
    }

    button.disabled = true;
    message.textContent = "Gerecht opslaan...";

    try {
      const session = await getValidSession();
      if (!session || !isOwner(session.user)) {
        throw new Error("Je Owner-sessie ontbreekt. Log opnieuw in.");
      }

      const headers = getHeaders(session.access_token);
      headers["Content-Type"] = "application/json";
      headers.Prefer = "return=representation";

      await supabaseRequest(
        dishesPath + (id ? "?id=eq." + encodeURIComponent(id) : ""),
        {
          method: id ? "PATCH" : "POST",
          headers: headers,
          body: JSON.stringify({
            title: title,
            description: description,
            price: price,
            imageLink: imageLink || null
          })
        }
      );

      form.reset();
      document.getElementById("dish-id").value = "";
      document.getElementById("dish-form-title").textContent = "Nieuw gerecht";
      cancelButton.hidden = true;
      message.textContent = "Het gerecht is opgeslagen.";
      await loadAdminDishes();
    } catch (error) {
      message.textContent = "Opslaan is mislukt: " + error.message;
    } finally {
      button.disabled = false;
    }
  };
}

async function setupAdminPage() {
  const page = document.getElementById("admin-page");
  if (!page) {
    return;
  }

  clearUserNavigation();
  const message = document.getElementById("admin-access-message");
  try {
    const session = await getValidSession();
    if (!session) {
      message.textContent = "Log in met het Owner-account om gerechten te beheren.";
      return;
    }

    showUserNavigation(session);

    if (!isOwner(session.user)) {
      message.textContent = "Je account heeft geen Owner-toegang.";
      return;
    }

    message.hidden = true;
    document.getElementById("admin-panel").hidden = false;
    setupDishForm();
    await loadAdminDishes();
  } catch (error) {
    message.textContent = "Owner-toegang controleren is mislukt: " + error.message;
  }
}

setupLogout();
setupAdminPage();
