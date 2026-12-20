import { dishesPath, getHeaders, supabaseRequest } from "./supabase.js";
import { formatPrice, safeImageLink } from "./dish-utils.js";
import { setupLogout, showLoggedInUser } from "./navigation.js";

function makeDishCard(dish) {
  const card = document.createElement("article");
  card.className = "dish-card";

  const imageBox = document.createElement("div");
  imageBox.className = "dish-image";
  const imageUrl = safeImageLink(dish.imageLink);

  if (imageUrl) {
    const image = document.createElement("img");
    image.src = imageUrl;
    image.alt = dish.title;
    imageBox.appendChild(image);
  }

  const info = document.createElement("div");
  info.className = "dish-info";

  const title = document.createElement("h2");
  title.textContent = dish.title;

  const description = document.createElement("p");
  description.textContent = dish.description;

  const price = document.createElement("strong");
  price.textContent = formatPrice(dish.price);

  info.appendChild(title);
  info.appendChild(description);
  info.appendChild(price);
  card.appendChild(imageBox);
  card.appendChild(info);
  return card;
}

export async function loadMenuDishes() {
  const grid = document.querySelector(".menu-grid");
  const message = document.getElementById("menu-message");
  if (!grid) {
    return;
  }

  grid.replaceChildren();
  message.textContent = "Menu wordt geladen...";

  try {
    const headers = getHeaders();
    const dishes = await supabaseRequest(
      dishesPath + "?select=id,title,description,price,imageLink,isVisible&isVisible=eq.true&order=title.asc",
      { method: "GET", headers: headers }
    );

    if (!dishes.length) {
      message.textContent = "Er staan nog geen gerechten op het menu.";
      return;
    }

    dishes.forEach((dish) => {
      grid.appendChild(makeDishCard(dish));
    });
    message.textContent = "";
  } catch (error) {
    message.textContent = "Het menu kon niet worden geladen: " + error.message;
  }
}

setupLogout();
showLoggedInUser();
loadMenuDishes();
