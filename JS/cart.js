const cartStorageKey = "yamie-order-cart";

export function getCart() {
  const saved = localStorage.getItem(cartStorageKey);
  if (!saved) {
    return [];
  }

  try {
    const cart = JSON.parse(saved);
    if (!Array.isArray(cart)) {
      return [];
    }

    return cart.filter((item) =>
      item
      && typeof item.dishId === "string"
      && typeof item.title === "string"
      && Number.isFinite(Number(item.price))
      && Number(item.price) >= 0
      && Number.isInteger(item.quantity)
      && item.quantity > 0
      && item.quantity <= 99
    ).map((item) => ({
      dishId: item.dishId,
      title: item.title,
      price: Number(item.price),
      quantity: item.quantity
    }));
  } catch (error) {
    localStorage.removeItem(cartStorageKey);
    return [];
  }
}

export function saveCart(cart) {
  localStorage.setItem(cartStorageKey, JSON.stringify(cart));
}

export function clearCart() {
  localStorage.removeItem(cartStorageKey);
}
