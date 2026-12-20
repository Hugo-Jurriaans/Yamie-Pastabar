export function safeImageLink(value) {
  if (!value) {
    return "";
  }

  if (value.indexOf("../MEDIA/IMAGES/") === 0) {
    return value;
  }

  try {
    const url = new URL(value, window.location.href);
    if (url.protocol === "https:" || url.protocol === "http:") {
      return url.href;
    }
  } catch (error) {
    return "";
  }

  return "";
}

export function formatPrice(value) {
  const price = Number(value);
  if (!Number.isFinite(price)) {
    return "Prijs op aanvraag";
  }

  return price.toLocaleString("nl-NL", {
    style: "currency",
    currency: "EUR"
  });
}

export function isSafeDishImage(value) {
  return !value || value.indexOf("../MEDIA/IMAGES/") === 0 || /^https?:\/\/\S+$/i.test(value);
}
