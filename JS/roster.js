import { getHeaders, getValidSession, isOwner, supabaseRequest } from "./supabase.js";
import { clearUserNavigation, setupLogout, showUserNavigation } from "./navigation.js";

const weekdayUnavailabilityPath = "/rest/v1/EmployeeWeekdayUnavailability";
const workRosterPath = "/rest/v1/WorkRoster";
const employeePath = "/rest/v1/Employees";
const weekdayNames = [
  "Zondag",
  "Maandag",
  "Dinsdag",
  "Woensdag",
  "Donderdag",
  "Vrijdag",
  "Zaterdag"
];

function getNetherlandsDate(date = new Date()) {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Amsterdam",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date).map((part) => [part.type, part.value])
  );
  return values.year + "-" + values.month + "-" + values.day;
}

function addDays(date, amount) {
  const value = new Date(date + "T12:00:00Z");
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}

function formatDate(date) {
  return new Date(date + "T12:00:00Z").toLocaleDateString("nl-NL", {
    timeZone: "Europe/Amsterdam",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  });
}

function formatMoney(value) {
  return new Intl.NumberFormat("nl-NL", {
    style: "currency",
    currency: "EUR"
  }).format(Number(value) || 0);
}

function formatDuration(seconds) {
  const totalSeconds = Math.max(0, Math.round(Number(seconds)));
  const minutes = Math.floor(totalSeconds / 60);
  const remainingSeconds = totalSeconds % 60;
  return minutes + " min " + String(remainingSeconds).padStart(2, "0") + " sec";
}

function createText(tagName, className, text) {
  const element = document.createElement(tagName);
  element.className = className;
  element.textContent = text;
  return element;
}

function jsonHeaders(session) {
  return {
    ...getHeaders(session.access_token),
    "Content-Type": "application/json"
  };
}

async function setupEmployeeRoster() {
  const accessMessage = document.getElementById("roster-access-message");
  const session = await getValidSession();
  if (!session) {
    accessMessage.textContent = "Log in met je keuken- of bezorgersaccount om je rooster te bekijken.";
    return;
  }

  const employee = await showUserNavigation(session);
  if (isOwner(session.user) || !employee) {
    accessMessage.textContent = "Deze pagina is alleen beschikbaar voor keuken- en bezorgmedewerkers.";
    return;
  }

  accessMessage.hidden = true;
  document.getElementById("employee-roster").hidden = false;

  const weekdaySelect = document.getElementById("unavailable-weekday");
  const availabilityMode = document.getElementById("weekday-availability-mode");
  const availabilityStart = document.getElementById("weekday-availability-start");
  const availabilityEnd = document.getElementById("weekday-availability-end");
  const availabilityTimeFields = document.getElementById("availability-time-fields");
  const availabilityReasonFields = document.getElementById("availability-reason-fields");
  const reasonSelect = document.getElementById("unavailable-reason");
  const otherReason = document.getElementById("unavailable-reason-other");

  function updateAvailabilityFields() {
    const isAvailable = availabilityMode.value === "available";
    availabilityTimeFields.hidden = !isAvailable;
    availabilityStart.required = isAvailable;
    availabilityEnd.required = isAvailable;
    availabilityReasonFields.hidden = isAvailable;
    reasonSelect.required = !isAvailable;
    otherReason.required = !isAvailable && reasonSelect.value === "Anders";
    otherReason.hidden = isAvailable || reasonSelect.value !== "Anders";
  }

  function updateOtherReason() {
    updateAvailabilityFields();
  }

  async function loadEmployeeAvailability() {
    const rosterList = document.getElementById("my-roster-list");
    const rosterMessage = document.getElementById("my-roster-message");
    const unavailableList = document.getElementById("my-unavailability-list");
    const unavailableMessage = document.getElementById("my-unavailability-message");
    rosterList.replaceChildren();
    unavailableList.replaceChildren();
    rosterMessage.textContent = "Rooster laden...";
    unavailableMessage.textContent = "Beschikbaarheid laden...";

    try {
      const headers = getHeaders(session.access_token);
      const [roster, unavailability] = await Promise.all([
        supabaseRequest(
          workRosterPath
            + "?select=work_date,start_time,end_time&employee_id=eq."
            + encodeURIComponent(employee.user_id)
            + "&work_date=gte."
            + getNetherlandsDate()
            + "&order=work_date.asc",
          { method: "GET", headers: headers }
        ),
        supabaseRequest(
          weekdayUnavailabilityPath
            + "?select=day_of_week,reason,availability_start,availability_end&employee_id=eq."
            + encodeURIComponent(employee.user_id)
            + "&order=day_of_week.asc",
          { method: "GET", headers: headers }
        )
      ]);
      if (!Array.isArray(roster) || !Array.isArray(unavailability)) {
        throw new Error("Supabase stuurde ongeldige roostergegevens terug.");
      }

      roster.forEach((entry) => {
        const row = createText("article", "roster-list-item", "");
        const details = document.createElement("div");
        details.className = "roster-item-details";
        details.appendChild(createText("strong", "", formatDate(entry.work_date)));
        details.appendChild(createText(
          "span",
          "",
          entry.start_time && entry.end_time
            ? "Dienst: " + String(entry.start_time).slice(0, 5)
              + "–" + String(entry.end_time).slice(0, 5)
            : "Diensttijden nog niet ingesteld."
        ));
        row.appendChild(details);
        rosterList.appendChild(row);
      });
      rosterMessage.textContent = roster.length
        ? ""
        : "Je bent nog niet voor toekomstige datums ingeroosterd.";

      unavailability.forEach((entry) => {
        const row = document.createElement("article");
        row.className = "roster-list-item";
        const details = document.createElement("div");
        details.className = "roster-item-details";
        details.appendChild(createText("strong", "", weekdayNames[entry.day_of_week]));
        const availabilityDescription = entry.reason
          ? "Niet beschikbaar: " + entry.reason
          : "Beschikbaar van "
            + String(entry.availability_start).slice(0, 5)
            + " tot "
            + String(entry.availability_end).slice(0, 5);
        details.appendChild(createText("span", "", availabilityDescription));

        const removeButton = document.createElement("button");
        removeButton.className = "secondary-button";
        removeButton.type = "button";
        removeButton.textContent = "Intrekken";
        removeButton.onclick = async () => {
          removeButton.disabled = true;
          unavailableMessage.textContent = "Verhindering intrekken...";
          try {
            await supabaseRequest(
              weekdayUnavailabilityPath
                + "?employee_id=eq."
                + encodeURIComponent(employee.user_id)
                + "&day_of_week=eq."
                + encodeURIComponent(entry.day_of_week),
              { method: "DELETE", headers: getHeaders(session.access_token) }
            );
            await loadEmployeeAvailability();
          } catch (error) {
            unavailableMessage.textContent = "Verhindering intrekken is mislukt: " + error.message;
            removeButton.disabled = false;
          }
        };
        row.appendChild(details);
        row.appendChild(removeButton);
        unavailableList.appendChild(row);
      });
      unavailableMessage.textContent = unavailability.length
        ? ""
        : "Je hebt geen wekelijkse verhinderingen opgegeven.";
    } catch (error) {
      rosterMessage.textContent = "Roostergegevens laden is mislukt: " + error.message;
      unavailableMessage.textContent = "Beschikbaarheid laden is mislukt: " + error.message;
    }
  }

  reasonSelect.onchange = updateOtherReason;
  availabilityMode.onchange = updateAvailabilityFields;
  updateOtherReason();
  document.getElementById("unavailability-form").onsubmit = async (event) => {
    event.preventDefault();
    const message = document.getElementById("unavailability-message");
    const dayOfWeek = Number(weekdaySelect.value);
    const isAvailable = availabilityMode.value === "available";
    const reason = isAvailable
      ? null
      : reasonSelect.value === "Anders"
        ? otherReason.value.trim()
        : reasonSelect.value;
    if (!weekdaySelect.value || !Number.isInteger(dayOfWeek)
        || dayOfWeek < 0 || dayOfWeek > 6
        || (isAvailable
          ? !availabilityStart.value
            || !availabilityEnd.value
            || availabilityStart.value >= availabilityEnd.value
          : !reason)) {
      message.textContent = isAvailable
        ? "Kies een weekdag en een geldige start- en eindtijd."
        : "Kies een weekdag en geef een reden op.";
      return;
    }

    const button = document.getElementById("save-unavailability");
    button.disabled = true;
    message.textContent = "Beschikbaarheid opslaan...";
    try {
      const result = await supabaseRequest("/rest/v1/rpc/set_employee_weekday_availability", {
        method: "POST",
        headers: jsonHeaders(session),
        body: JSON.stringify({
          p_day_of_week: dayOfWeek,
          p_availability_start: isAvailable ? availabilityStart.value : null,
          p_availability_end: isAvailable ? availabilityEnd.value : null,
          p_reason: reason
        })
      });
      if (!result || Number(result.day_of_week) !== dayOfWeek) {
        throw new Error("Supabase heeft de verhindering niet bevestigd.");
      }
      weekdaySelect.value = "";
      availabilityMode.value = "available";
      availabilityStart.value = "";
      availabilityEnd.value = "";
      reasonSelect.value = "";
      otherReason.value = "";
      updateOtherReason();
      message.textContent = "Je wekelijkse beschikbaarheid is opgeslagen.";
      await loadEmployeeAvailability();
    } catch (error) {
      message.textContent = "Beschikbaarheid opslaan is mislukt: " + error.message;
    } finally {
      button.disabled = false;
    }
  };

  await loadEmployeeAvailability();
}

async function setupRosterManagement() {
  const accessMessage = document.getElementById("roster-access-message");
  const session = await getValidSession();
  if (!session) {
    accessMessage.textContent = "Log in met het beheerdersaccount om roosters te beheren.";
    return;
  }
  await showUserNavigation(session);
  if (!isOwner(session.user)) {
    accessMessage.textContent = "Alleen de beheerder kan roosters beheren.";
    return;
  }

  accessMessage.hidden = true;
  document.getElementById("roster-management").hidden = false;
  const dateInput = document.getElementById("roster-date");
  dateInput.min = getNetherlandsDate();
  dateInput.value = getNetherlandsDate();
  let employees = [];

  async function loadPerformance() {
    const message = document.getElementById("performance-message");
    message.textContent = "Prestaties laden...";
    try {
      const performance = await supabaseRequest("/rest/v1/rpc/get_employee_performance", {
        method: "POST",
        headers: jsonHeaders(session),
        body: "{}"
      });
      if (!Array.isArray(performance)) {
        throw new Error("Supabase stuurde geen geldige prestatiegegevens terug.");
      }

      const lists = {
        Keuken: document.getElementById("kitchen-performance"),
        Bezorger: document.getElementById("delivery-performance")
      };
      Object.values(lists).forEach((list) => list.replaceChildren());
      ["Keuken", "Bezorger"].forEach((role) => {
        const staffForRole = performance
          .filter((staff) => staff.role === role)
          .sort((first, second) =>
            Number(second.completed_orders) - Number(first.completed_orders)
          );
        if (!staffForRole.length) {
          lists[role].appendChild(createText("p", "roster-message", "Er zijn geen medewerkers met deze rol."));
          return;
        }
        const mostCompleted = Math.max(...staffForRole.map((staff) => Number(staff.completed_orders)));
        const fastest = staffForRole
          .filter((staff) => staff.average_seconds !== null)
          .sort((first, second) =>
            Number(first.average_seconds) - Number(second.average_seconds)
          )[0];

        staffForRole.forEach((staff, index) => {
          const row = document.createElement("article");
          row.className = "performance-row";
          row.appendChild(createText("span", "performance-rank", String(index + 1) + "."));
          const details = document.createElement("div");
          details.className = "performance-details";
          details.appendChild(createText("strong", "", staff.employee_name));
          const average = staff.average_seconds === null
            ? "Nog geen snelheid gemeten"
            : role === "Keuken"
              ? "Gemiddeld " + formatDuration(staff.average_seconds) + " tot ‘Klaar’"
              : "Gemiddeld " + formatDuration(staff.average_seconds) + " bezorgtijd";
          details.appendChild(createText(
            "span",
            "",
            staff.completed_orders + " afgeronde bestellingen · " + average
          ));
          const highlights = [];
          if (Number(staff.completed_orders) > 0
              && Number(staff.completed_orders) === mostCompleted) {
            highlights.push("Meeste afgerond");
          }
          if (fastest && fastest.employee_id === staff.employee_id) {
            highlights.push("Snelste gemiddelde tijd");
          }
          if (highlights.length) {
            details.appendChild(createText("span", "performance-highlights", highlights.join(" · ")));
          }
          row.appendChild(details);
          lists[role].appendChild(row);
        });
      });
      if (!performance.length) {
        message.textContent = "Er zijn nog geen medewerkers of meetgegevens.";
        return;
      }
      message.textContent = "Gebaseerd op statuswijzigingen van de laatste 30 dagen. Medewerkers met de meeste afgeronde bestellingen staan bovenaan.";
    } catch (error) {
      message.textContent = "Prestaties laden is mislukt: " + error.message;
    }
  }

  async function loadRosterDate() {
    const list = document.getElementById("available-staff-list");
    const message = document.getElementById("roster-management-message");
    const summary = document.getElementById("staffing-summary");
    const saveButton = document.getElementById("save-work-roster");
    list.replaceChildren();
    saveButton.disabled = true;
    message.textContent = "Roostergegevens laden...";
    summary.textContent = "Bezettingsadvies laden...";

    const date = dateInput.value;
    if (!date || date < getNetherlandsDate()) {
      message.textContent = "Kies vandaag of een toekomstige datum.";
      summary.textContent = "";
      return;
    }
    const previousDate = addDays(date, -7);
    const dayOfWeek = new Date(date + "T12:00:00Z").getUTCDay();
    try {
      const headers = getHeaders(session.access_token);
      const [unavailability, roster, summaryResult] = await Promise.all([
        supabaseRequest(
          weekdayUnavailabilityPath
            + "?select=employee_id,reason,availability_start,availability_end&day_of_week=eq."
            + encodeURIComponent(dayOfWeek),
          { method: "GET", headers: headers }
        ),
        supabaseRequest(
          workRosterPath
            + "?select=employee_id,start_time,end_time&work_date=eq."
            + encodeURIComponent(date),
          { method: "GET", headers: headers }
        ),
        supabaseRequest("/rest/v1/rpc/get_roster_day_summary", {
          method: "POST",
          headers: jsonHeaders(session),
          body: JSON.stringify({ p_work_date: date })
        })
      ]);
      if (!Array.isArray(unavailability) || !Array.isArray(roster)
          || !summaryResult || summaryResult.previous_date !== previousDate) {
        throw new Error("Supabase stuurde ongeldige gegevens voor deze roosterdatum terug.");
      }

      const availabilityById = new Map(
        unavailability.map((entry) => [entry.employee_id, entry])
      );
      const rosterById = new Map(roster.map((entry) => [entry.employee_id, entry]));
      const suggestedCount = Number(summaryResult.kitchen_count) + Number(summaryResult.delivery_count);
      const advice = suggestedCount
        ? "Advies (zelfde bezetting als vorige week): "
          + summaryResult.kitchen_count + " keukenmedewerker(s) en "
          + summaryResult.delivery_count + " bezorger(s)."
        : "Vorige week was er nog geen rooster voor deze dag; kies zelf de bezetting.";
      summary.textContent = formatDate(previousDate) + ": "
        + summaryResult.completed_orders + " afgeronde bestellingen, "
        + formatMoney(summaryResult.sales_total) + " omzet. " + advice;

      ["Keuken", "Bezorger"].forEach((role) => {
        const group = document.createElement("section");
        group.className = "staff-group";
        group.appendChild(createText("h3", "", role === "Keuken" ? "Keuken" : "Bezorging"));
        const staffForRole = employees.filter((employee) => employee.role === role);
        if (!staffForRole.length) {
          group.appendChild(createText("p", "roster-message", "Er zijn geen medewerkers met deze rol."));
        }
        staffForRole.forEach((employee) => {
          const availability = availabilityById.get(employee.user_id);
          const reason = availability && availability.reason;
          const existingShift = rosterById.get(employee.user_id);
          const row = document.createElement("div");
          row.className = reason
            ? "staff-assignment-row staff-choice-unavailable"
            : "staff-assignment-row";

          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.name = "employee";
          checkbox.value = employee.user_id;
          checkbox.checked = Boolean(existingShift);
          checkbox.disabled = Boolean(reason) && !checkbox.checked;
          checkbox.setAttribute("aria-label", "Rooster " + (employee.name || employee.email));

          const details = document.createElement("div");
          details.className = "staff-choice-details";
          details.appendChild(createText("strong", "", employee.name || employee.email));
          let availabilityText = employee.email;
          if (reason) {
            availabilityText = "Niet beschikbaar op "
              + weekdayNames[dayOfWeek].toLowerCase()
              + ": "
              + reason;
          } else if (availability) {
            availabilityText = "Beschikbaar tussen "
              + String(availability.availability_start).slice(0, 5)
              + " en "
              + String(availability.availability_end).slice(0, 5);
          } else {
            availabilityText = "Geen tijdsbeperking opgegeven.";
          }
          details.appendChild(createText(
            "span",
            reason ? "staff-unavailable" : "",
            availabilityText
          ));

          const shiftTimes = document.createElement("div");
          shiftTimes.className = "staff-shift-times";
          const startLabel = document.createElement("label");
          startLabel.textContent = "Dienst vanaf";
          const startInput = document.createElement("input");
          startInput.type = "time";
          startInput.className = "staff-shift-start";
          startInput.value = existingShift && existingShift.start_time
            ? String(existingShift.start_time).slice(0, 5)
            : availability && availability.availability_start
              ? String(availability.availability_start).slice(0, 5)
              : "";
          startLabel.appendChild(startInput);

          const endLabel = document.createElement("label");
          endLabel.textContent = "tot";
          const endInput = document.createElement("input");
          endInput.type = "time";
          endInput.className = "staff-shift-end";
          endInput.value = existingShift && existingShift.end_time
            ? String(existingShift.end_time).slice(0, 5)
            : availability && availability.availability_end
              ? String(availability.availability_end).slice(0, 5)
              : "";
          endLabel.appendChild(endInput);
          [startInput, endInput].forEach((input) => {
            input.required = checkbox.checked;
            input.disabled = !checkbox.checked;
          });
          checkbox.onchange = () => {
            [startInput, endInput].forEach((input) => {
              input.required = checkbox.checked;
              input.disabled = !checkbox.checked;
            });
          };

          shiftTimes.appendChild(startLabel);
          shiftTimes.appendChild(endLabel);
          row.appendChild(checkbox);
          row.appendChild(details);
          row.appendChild(shiftTimes);
          group.appendChild(row);
        });
        list.appendChild(group);
      });

      message.textContent = "";
      saveButton.disabled = false;
    } catch (error) {
      message.textContent = "Roostergegevens laden is mislukt: " + error.message;
      summary.textContent = "";
    }
  }

  document.getElementById("work-roster-form").onsubmit = async (event) => {
    event.preventDefault();
    const message = document.getElementById("roster-management-message");
    const assignments = Array.from(
      document.querySelectorAll(".staff-assignment-row")
    ).filter((row) => row.querySelector('input[name="employee"]').checked)
      .map((row) => ({
        employee_id: row.querySelector('input[name="employee"]').value,
        start_time: row.querySelector(".staff-shift-start").value,
        end_time: row.querySelector(".staff-shift-end").value
      }));
    if (assignments.some((assignment) =>
      !assignment.start_time
      || !assignment.end_time
      || assignment.start_time >= assignment.end_time
    )) {
      message.textContent = "Vul voor iedere ingeroosterde medewerker een geldige start- en eindtijd in.";
      return;
    }
    const button = document.getElementById("save-work-roster");
    button.disabled = true;
    message.textContent = "Rooster opslaan...";
    try {
      const result = await supabaseRequest("/rest/v1/rpc/set_work_roster", {
        method: "POST",
        headers: jsonHeaders(session),
        body: JSON.stringify({
          p_work_date: dateInput.value,
          p_assignments: assignments
        })
      });
      if (!result || result.work_date !== dateInput.value) {
        throw new Error("Supabase heeft het rooster niet bevestigd.");
      }
      const savedDate = dateInput.value;
      await loadRosterDate();
      if (!message.textContent) {
        message.textContent = "Rooster opgeslagen voor " + formatDate(savedDate) + ".";
      }
    } catch (error) {
      message.textContent = "Rooster opslaan is mislukt: " + error.message;
      button.disabled = false;
    }
  };

  dateInput.onchange = loadRosterDate;
  try {
    employees = await supabaseRequest(
      employeePath + "?select=user_id,name,email,role&order=role.asc,name.asc",
      { method: "GET", headers: getHeaders(session.access_token) }
    );
    if (!Array.isArray(employees)) {
      throw new Error("Supabase stuurde geen geldige medewerkerslijst terug.");
    }
  } catch (error) {
    document.getElementById("roster-management-message").textContent =
      "Medewerkers laden is mislukt: " + error.message;
    document.getElementById("staffing-summary").textContent = "";
    return;
  }

  await Promise.all([
    loadRosterDate(),
    loadPerformance()
  ]);
}

async function setupRosterPage() {
  setupLogout();
  clearUserNavigation();
  const isManagerPage = Boolean(document.getElementById("roster-management"));
  try {
    if (isManagerPage) {
      await setupRosterManagement();
    } else {
      await setupEmployeeRoster();
    }
  } catch (error) {
    document.getElementById("roster-access-message").textContent =
      "Toegang controleren is mislukt: " + error.message;
  }
}

setupRosterPage();
