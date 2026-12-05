try {
    document.documentElement.dataset.theme = localStorage.getItem('theme') === 'Dark' ? 'Dark' : 'Light';
} catch {
    document.documentElement.dataset.theme = 'Light';
}
