import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { addBook, editBook } from '../../../service/BookService';
import { isHttpsResourceUrl } from '../../utils/resourceUrl';
import { BookCover } from '../BookCover/BookCover';
import style from './CreateBook.module.css';

const allowedCoverTypes = ['image/jpeg', 'image/png', 'image/webp'];
const coverHint = 'JPEG, PNG or WebP, up to 2 MiB, 4096 px per side and 8 megapixels.';
const fieldLimits = { title: 300, url: 2048, additionalInfo: 12000 };

export function BookForm({ book }) {
    const navigate = useNavigate();
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    async function submit(event) {
        event.preventDefault();
        if (submitting) return;
        const form = new FormData(event.currentTarget);
        const title = form.get('title').trim();
        const url = form.get('url').trim();
        const additionalInfo = form.get('additionalInfo').trim();
        const selectedFile = form.get('image');
        const image = selectedFile?.name ? selectedFile : null;

        if (!title || !additionalInfo) {
            return setError('Enter a title and a description.');
        }
        if (title.length > fieldLimits.title || url.length > fieldLimits.url ||
            additionalInfo.length > fieldLimits.additionalInfo) {
            return setError('Use up to 300 characters for the title, 2048 for the URL and 12000 for the description.');
        }
        if (!isHttpsResourceUrl(url)) {
            return setError('Enter a valid HTTPS resource URL without a username or password.');
        }
        if (image && (!allowedCoverTypes.includes(image.type) || image.size > 2 * 1024 * 1024)) {
            return setError(`Choose a cover in one of these formats. ${coverHint}`);
        }

        setError('');
        setSubmitting(true);
        try {
            const fields = { title, url, additionalInfo, image };
            if (book) await editBook(book._id, fields);
            else await addBook(fields);
            navigate('/my-submissions', {
                state: { notice: book ? 'Changes saved and sent for review.' : 'Book submitted for review.' },
            });
        } catch (requestError) {
            setError(requestError.message);
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <div className={book ? style.main : `${style.main} ${style['photo-background']}`}>
            <form className={style.form} onSubmit={submit} aria-busy={submitting}>
                <h1>{book ? 'Edit submission' : 'Suggest a book'}</h1>
                <p>{book ? 'Saving sends this book back for review.' : 'Share a programming book or learning resource with the community.'}</p>
                <fieldset disabled={submitting}>
                    <label htmlFor="book-title">Title</label>
                    <input id="book-title" name="title" defaultValue={book?.title} required />

                    <label htmlFor="book-url">Resource URL</label>
                    <input id="book-url" name="url" type="url" defaultValue={book?.url} placeholder="https://…" aria-describedby={book && !isHttpsResourceUrl(book.url) ? 'resource-url-hint' : undefined} required />
                    {book && !isHttpsResourceUrl(book.url) && (
                        <small id="resource-url-hint">Replace the existing address with a valid HTTPS URL before saving.</small>
                    )}

                    <label htmlFor="book-description">Description</label>
                    <textarea id="book-description" name="additionalInfo" defaultValue={book?.additionalInfo} rows={5} required />

                    <label htmlFor="book-cover">{book ? 'Replace cover (optional)' : 'Cover image'}</label>
                    {(book?.image || book?.managedCover) && (
                        <BookCover
                            bookId={book._id}
                            image={book.image}
                            managedCover={book.managedCover}
                            authenticated
                            className={style.cover}
                            alt="Current cover"
                        />
                    )}
                    <input id="book-cover" name="image" type="file" accept={allowedCoverTypes.join(',')} aria-describedby="cover-hint" required={!book} />
                    <small id="cover-hint">{coverHint}</small>
                </fieldset>
                {error && <p className={style.error} role="alert">{error}</p>}
                <div className={style.actions}>
                    <button type="submit" disabled={submitting}>
                        {submitting ? 'Saving…' : book ? 'Save and resubmit' : 'Submit for review'}
                    </button>
                    <Link to="/my-submissions">My submissions</Link>
                </div>
            </form>
        </div>
    );
}
