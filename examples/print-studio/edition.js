document.addEventListener('DOMContentLoaded', () => {
  const edition = document.querySelector('#edition');
  for (let i = 1; i <= 250; i++) {
    edition.textContent = String(i);
  }
});
