export const dateNow = () => new Date().toLocaleString('ru-RU');

export const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
