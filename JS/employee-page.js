import { getValidSession, isOwner } from "./supabase.js";
import { clearUserNavigation, setupLogout, showUserNavigation } from "./navigation.js";
import { setupOrderDashboard } from "./order-dashboard.js";

async function setupEmployeePage() {
  const page = document.getElementById("employee-page");
  const message = document.getElementById("employee-access-message");
  const requiredRole = page.dataset.requiredRole;

  clearUserNavigation();

  try {
    const session = await getValidSession();
    if (!session) {
      message.textContent = "Log in met je medewerkersaccount om deze pagina te bekijken.";
      return;
    }

    const employee = await showUserNavigation(session);

    if (isOwner(session.user)) {
      message.textContent = "Deze pagina is alleen beschikbaar voor medewerkers met de juiste rol.";
      return;
    }

    if (!employee || employee.role !== requiredRole) {
      message.textContent = "Je account heeft geen toegang tot deze medewerkerspagina.";
      return;
    }

    message.hidden = true;
    document.getElementById("employee-content").hidden = false;
    setupOrderDashboard(session, requiredRole);
  } catch (error) {
    message.textContent = "Toegang controleren is mislukt: " + error.message;
  }
}

setupLogout();
setupEmployeePage();
