import { getHeaders, supabaseRequest } from "./supabase.js";

const employeesPath = "/rest/v1/Employees";

export async function getEmployeeByUserId(userId, accessToken) {
  const employees = await supabaseRequest(
    employeesPath
      + "?select=user_id,name,email,role&user_id=eq."
      + encodeURIComponent(userId),
    { method: "GET", headers: getHeaders(accessToken) }
  );

  if (!Array.isArray(employees) || employees.length > 1) {
    throw new Error("Supabase stuurde een ongeldig medewerkersprofiel terug.");
  }

  return employees[0] || null;
}

export async function getEmployees(accessToken) {
  const employees = await supabaseRequest(
    employeesPath + "?select=user_id,name,email,role&order=name.asc",
    { method: "GET", headers: getHeaders(accessToken) }
  );

  if (!Array.isArray(employees)) {
    throw new Error("Supabase stuurde een ongeldige medewerkerslijst terug.");
  }

  return employees;
}
