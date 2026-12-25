import { priceForOrder } from './pricing.mjs';
const quantity = document.querySelector('#quantity');
const total = document.querySelector('#total');
const shipping = document.querySelector('#shipping');
document.querySelector('#delivery').addEventListener('click', () => {
  const count = Number(quantity.value);
  if (count < 1) return;
  shipping.textContent = 'Delivery';
  total.textContent = '€' + (priceForOrder(count) + 2);
});
