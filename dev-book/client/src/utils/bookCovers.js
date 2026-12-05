const placeholder = '/book-covers/no-cover.svg';

const localCovers = {
    '/book-covers/javascript.jpg': { src: '/book-covers/optimized/javascript-720.webp', width: 720, height: 951 },
    '/book-covers/vuejs.png': { src: '/book-covers/optimized/vuejs-720.webp', width: 720, height: 960 },
};

export function getBookCover(image) {
    return Object.hasOwn(localCovers, image) ? localCovers[image] : { src: image || placeholder };
}

export function recoverBookCover(event, original) {
    const img = event.currentTarget;
    const current = img.getAttribute('src');
    if (current === placeholder) return;
    img.src = Object.hasOwn(localCovers, original) && current === localCovers[original].src
        ? original
        : placeholder;
}
