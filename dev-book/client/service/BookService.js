import { readSession } from './session';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3030';

export function bookCoverUrl(id) {
    return `${API_URL}/book/${encodeURIComponent(id)}/cover`;
}

export async function fetchBookCover(id, signal) {
    const token = readSession()?.token;
    if (!token) throw new Error('Authentication required');
    const response = await fetch(bookCoverUrl(id), {
        signal,
        redirect: 'error',
        headers: { 'X-Authorization': token },
    });
    if (!response.ok) throw new Error('Cover unavailable');
    const blob = await response.blob();
    if (signal.aborted || token !== readSession()?.token) throw new Error('Session changed');
    return blob;
}

async function requestBook(path, { authenticated = false, ...options } = {}) {
    const token = authenticated ? readSession()?.token : undefined;
    if (token) options.headers = { 'X-Authorization': token };
    const response = await fetch(`${API_URL}/book${path}`, options);
    const data = await response.json().catch(() => null);
    if (!response.ok) {
        if (authenticated && !options.signal?.aborted && response.status === 401 && token === readSession()?.token) {
            window.dispatchEvent(new Event('auth:unauthorized'));
        }
        throw new Error(data?.error || `Book request failed (${response.status}).`);
    }
    return data;
}

function bookForm({ title, url, additionalInfo, image }) {
    const form = new FormData();
    form.set('title', title);
    form.set('url', url);
    form.set('additionalInfo', additionalInfo);
    if (image) form.set('image', image);
    return form;
}

export function addBook(book) {
    return requestBook('/add', { authenticated: true, method: 'POST', body: bookForm(book) });
}

export function getAllBooks(signal) {
    return requestBook('', { signal });
}

export function getOneBook(id, signal) {
    return requestBook(`/${id}`, { signal });
}

export function getMyBooks(signal) {
    return requestBook('/mine', { authenticated: true, signal });
}

export function getMyBook(id, signal) {
    return requestBook(`/mine/${id}`, { authenticated: true, signal });
}

export function editBook(id, book) {
    return requestBook(`/${id}`, { authenticated: true, method: 'PUT', body: bookForm(book) });
}

export function deleteBook(id) {
    return requestBook(`/${id}`, { authenticated: true, method: 'DELETE' });
}

export function getPendingBooks(signal) {
    return requestBook('/admin/pending', { authenticated: true, signal });
}

export function approveBook(id) {
    return requestBook(`/admin/${id}/approve`, { authenticated: true, method: 'PATCH' });
}

export function rejectBook(id) {
    return requestBook(`/admin/${id}/reject`, { authenticated: true, method: 'PATCH' });
}
