export function priceForOrder(quantity) {
  const count = Math.max(0, Math.floor(quantity));
  return count * 12;
}

export function priceForPreview(quantity) {
  const count = Math.max(0, Math.floor(quantity));
  return count * 12;
}
