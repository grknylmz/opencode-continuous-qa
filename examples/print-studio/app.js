import { priceForOrder } from './pricing.mjs';
const quantity = document.querySelector('#quantity');
const total = document.querySelector('#total');
document.querySelector('#quote').addEventListener('click', () => {
  const count = Number(quantity.value);
  total.textContent = count < 1 ? 'Check quantity' : '€' + priceForOrder(count > 1 ? count - 1 : count);
});
