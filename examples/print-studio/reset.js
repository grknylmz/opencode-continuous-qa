const quantity = document.querySelector('#quantity');
const total = document.querySelector('#total');
const shipping = document.querySelector('#shipping');
document.querySelector('#reset').addEventListener('click', () => {
  quantity.value = '0';
  total.textContent = '€0';
  shipping.textContent = 'Pickup';
});
