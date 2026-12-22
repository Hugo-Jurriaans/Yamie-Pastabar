import { dishesPath, getHeaders, getValidSession, isOwner, supabaseRequest } from "./supabase.js";
import { formatPrice, isSafeDishImage, safeImageLink } from "./dish-utils.js";
import { getEmployees } from "./employees.js";
import { clearUserNavigation, setupLogout, showUserNavigation } from "./navigation.js";

const shopHoursPath = "/rest/v1/ShopHours";
const weekdayNames = [
  "zondag",
  "maandag",
  "dinsdag",
  "woensdag",
  "donderdag",
  "vrijdag",
  "zaterdag"
];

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
        throw new Error("Je Eigenaar-sessie ontbreekt. Log opnieuw in.");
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

async function loadShopHours() {
  const form = document.getElementById("shop-hours-form");
  const status = document.getElementById("shop-hours-status");
  const message = document.getElementById("shop-hours-message");
  const saveButton = document.getElementById("save-shop-hours");
  const daySelect = document.getElementById("shop-day-select");
  const openingInput = document.getElementById("shop-opening-time");
  const closingInput = document.getElementById("shop-closing-time");
  const closedInput = document.getElementById("shop-day-closed");
  const weeklyHours = new Map();

  function updateTimeInputAvailability() {
    openingInput.disabled = closedInput.checked;
    closingInput.disabled = closedInput.checked;
    openingInput.required = !closedInput.checked;
    closingInput.required = !closedInput.checked;
  }

  function updateTimeInputs() {
    const hours = weeklyHours.get(Number(daySelect.value));
    openingInput.value = hours && hours.openingTime ? hours.openingTime : "";
    closingInput.value = hours && hours.closingTime ? hours.closingTime : "";
    closedInput.checked = !hours || !hours.openingTime || !hours.closingTime;
    updateTimeInputAvailability();
    updateSelectedDayStatus();
  }

  function updateSelectedDayStatus() {
    const hours = weeklyHours.get(Number(daySelect.value));
    const dayName = weekdayNames[Number(daySelect.value)];
    status.textContent = hours && hours.openingTime && hours.closingTime
      ? dayName + ": open " + hours.openingTime + " – " + hours.closingTime
      : dayName + ": gesloten.";
  }

  function getCurrentNetherlandsDay() {
    const weekday = new Intl.DateTimeFormat("en-US", {
      timeZone: "Europe/Amsterdam",
      weekday: "short"
    }).format(new Date());
    const dayNumbers = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return dayNumbers[weekday];
  }

  daySelect.onchange = updateTimeInputs;
  closedInput.onchange = updateTimeInputAvailability;
  form.onsubmit = async (event) => {
    event.preventDefault();
    const dayOfWeek = Number(daySelect.value);
    const isClosed = closedInput.checked;
    const openingTime = isClosed ? null : openingInput.value;
    const closingTime = isClosed ? null : closingInput.value;

    if (!isClosed && (!openingTime || !closingTime)) {
      message.textContent = "Vul zowel de openingstijd als de sluitingstijd in.";
      return;
    }
    if (!isClosed && openingTime === closingTime) {
      message.textContent = "De openings- en sluitingstijd mogen niet hetzelfde zijn.";
      return;
    }

    saveButton.disabled = true;
    message.textContent = "Openingstijden opslaan...";

    try {
      const session = await getValidSession();
      if (!session || !isOwner(session.user)) {
        throw new Error("Je Eigenaar-sessie ontbreekt. Log opnieuw in.");
      }

      const headers = getHeaders(session.access_token);
      headers["Content-Type"] = "application/json";
      headers.Prefer = "return=representation";
      const updatedSettings = await supabaseRequest(
        shopHoursPath + "?day_of_week=eq." + dayOfWeek,
        {
          method: "PATCH",
          headers: headers,
          body: JSON.stringify({
            opening_time: openingTime,
            closing_time: closingTime
          })
        }
      );
      if (!Array.isArray(updatedSettings) || updatedSettings.length !== 1) {
        throw new Error("De openingstijden konden niet worden opgeslagen. Voer de bijgewerkte SQL-setup uit.");
      }

      weeklyHours.set(dayOfWeek, { openingTime: openingTime, closingTime: closingTime });
      updateSelectedDayStatus();
      message.textContent = "Openingstijden opgeslagen.";
    } catch (error) {
      message.textContent = "Openingstijden opslaan is mislukt: " + error.message;
    } finally {
      saveButton.disabled = false;
    }
  };

  saveButton.disabled = true;
  status.textContent = "Openingstijden laden...";
  message.textContent = "";

  try {
    const session = await getValidSession();
    if (!session || !isOwner(session.user)) {
      throw new Error("Alleen een Eigenaar kan openingstijden beheren.");
    }

    const settings = await supabaseRequest(
      shopHoursPath + "?select=day_of_week,opening_time,closing_time&order=day_of_week.asc",
      { method: "GET", headers: getHeaders(session.access_token) }
    );
    if (!Array.isArray(settings) || settings.length !== 7) {
      throw new Error("Weekopeningstijden ontbreken. Voer de bijgewerkte sectie SHOP OPENING HOURS uit in Supabase.");
    }

    settings.forEach((setting) => {
      const openingTime = typeof setting.opening_time === "string"
        ? setting.opening_time.slice(0, 5)
        : null;
      const closingTime = typeof setting.closing_time === "string"
        ? setting.closing_time.slice(0, 5)
        : null;
      weeklyHours.set(Number(setting.day_of_week), {
        openingTime: openingTime,
        closingTime: closingTime
      });
    });

    const currentDay = getCurrentNetherlandsDay();
    if (currentDay !== undefined && weeklyHours.has(currentDay)) {
      daySelect.value = String(currentDay);
    }
    updateTimeInputs();
  } catch (error) {
    status.textContent = "Openingstijden konden niet worden geladen.";
    message.textContent = error.message;
  } finally {
    saveButton.disabled = false;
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
        throw new Error("Je Eigenaar-sessie ontbreekt. Log opnieuw in.");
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

function setupEmployeeForm() {
  const form = document.getElementById("employee-form");
  if (!form) {
    return;
  }

  const message = document.getElementById("employee-form-message");
  const button = form.querySelector(".submit-button");

  form.onsubmit = async (event) => {
    event.preventDefault();
    const data = new FormData(form);

    message.textContent = "Medewerker aanmaken...";
    button.disabled = true;

    try {
      await employeeAdminRequest({
        action: "create",
        name: data.get("name").trim(),
        email: data.get("email").trim(),
        password: data.get("password"),
        role: data.get("role")
      });

      form.reset();
      message.textContent = "De medewerker is aangemaakt en kan direct inloggen.";
      await loadEmployees();
    } catch (error) {
      message.textContent = "Medewerker aanmaken is mislukt: " + error.message;
    } finally {
      button.disabled = false;
    }
  };
}

async function employeeAdminRequest(data) {
  const session = await getValidSession();
  if (!session || !isOwner(session.user)) {
    throw new Error("Je Eigenaar-sessie ontbreekt. Log opnieuw in.");
  }

  const headers = getHeaders(session.access_token);
  headers["Content-Type"] = "application/json";

  return supabaseRequest("/functions/v1/admin-create-user", {
    method: "POST",
    headers: headers,
    body: JSON.stringify(data)
  });
}

async function loadEmployees() {
  const list = document.getElementById("employee-list");
  const message = document.getElementById("employee-list-message");
  if (!list || !message) {
    return false;
  }

  message.textContent = "Medewerkers laden...";
  list.replaceChildren();

  try {
    const session = await getValidSession();
    if (!session || !isOwner(session.user)) {
      throw new Error("Alleen een Eigenaar kan de medewerkerslijst bekijken.");
    }

    const employees = await getEmployees(session.access_token);
    employees.forEach((employee) => {
      list.appendChild(makeEmployeeRow({
        ...employee,
        id: employee.user_id
      }));
    });
    message.textContent = employees.length ? "" : "Er zijn nog geen medewerkers.";
    return true;
  } catch (error) {
    message.textContent = "Medewerkers laden is mislukt: " + error.message;
    return false;
  }
}

function makeEmployeeRow(employee) {
  const row = document.createElement("article");
  row.className = "employee-admin-item";

  const details = document.createElement("div");
  details.className = "employee-admin-details";

  const name = document.createElement("h3");
  name.textContent = employee.name || employee.email;

  const email = document.createElement("p");
  email.textContent = employee.email;

  const role = document.createElement("span");
  role.className = "employee-role";
  role.textContent = employee.role;

  const actions = document.createElement("div");
  actions.className = "employee-admin-actions";

  const editButton = document.createElement("button");
  editButton.className = "secondary-button";
  editButton.type = "button";
  editButton.textContent = "Bewerken";
  editButton.onclick = () => {
    document.getElementById("employee-edit-id").value = employee.id;
    document.getElementById("employee-edit-name").value = employee.name;
    document.getElementById("employee-edit-email").value = employee.email;
    document.getElementById("employee-edit-password").value = "";
    document.getElementById("employee-edit-role").value = employee.role;
    document.getElementById("employee-edit-message").textContent = "";
    document.getElementById("employee-edit-dialog").showModal();
  };

  const deleteButton = document.createElement("button");
  deleteButton.className = "danger-button";
  deleteButton.type = "button";
  deleteButton.textContent = "Verwijderen";
  deleteButton.onclick = async () => {
    if (!window.confirm("Weet je zeker dat je deze medewerker wilt verwijderen?")) {
      return;
    }

    deleteButton.disabled = true;
    document.getElementById("employee-list-message").textContent = "Medewerker verwijderen...";
    try {
      await employeeAdminRequest({ action: "delete", userId: employee.id });
      if (await loadEmployees()) {
        document.getElementById("employee-list-message").textContent = "De medewerker is verwijderd.";
      }
    } catch (error) {
      document.getElementById("employee-list-message").textContent =
        "Medewerker verwijderen is mislukt: " + error.message;
      deleteButton.disabled = false;
    }
  };

  details.appendChild(name);
  details.appendChild(email);
  actions.appendChild(editButton);
  actions.appendChild(deleteButton);
  row.appendChild(details);
  row.appendChild(role);
  row.appendChild(actions);
  return row;
}

function setupEmployeeEditing() {
  const dialog = document.getElementById("employee-edit-dialog");
  const form = document.getElementById("employee-edit-form");
  const message = document.getElementById("employee-edit-message");
  const cancelButton = document.getElementById("cancel-employee-edit");
  const refreshButton = document.getElementById("refresh-employees");
  const button = form.querySelector(".submit-button");

  refreshButton.onclick = loadEmployees;
  cancelButton.onclick = () => dialog.close();
  dialog.onclose = () => {
    form.reset();
    message.textContent = "";
  };

  form.onsubmit = async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const password = data.get("password");
    const employee = {
      action: "update",
      userId: data.get("userId"),
      name: data.get("name").trim(),
      email: data.get("email").trim(),
      role: data.get("role")
    };
    if (password) {
      employee.password = password;
    }

    button.disabled = true;
    message.textContent = "Wijzigingen opslaan...";
    try {
      await employeeAdminRequest(employee);
      dialog.close();
      if (await loadEmployees()) {
        document.getElementById("employee-list-message").textContent = "De medewerker is bijgewerkt.";
      }
    } catch (error) {
      message.textContent = "Bijwerken is mislukt: " + error.message;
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
      message.textContent = "Log in met het Eigenaar-account om gerechten te beheren.";
      return;
    }

    await showUserNavigation(session);

    if (!isOwner(session.user)) {
      message.textContent = "Je account heeft geen Eigenaarstoegang.";
      return;
    }

    message.hidden = true;
    document.getElementById("admin-panel").hidden = false;
    setupDishForm();
    setupEmployeeForm();
    setupEmployeeEditing();
    await loadShopHours();
    await loadEmployees();
    await loadAdminDishes();
  } catch (error) {
    message.textContent = "Eigenaarstoegang controleren is mislukt: " + error.message;
  }
}

setupLogout();
setupAdminPage();
