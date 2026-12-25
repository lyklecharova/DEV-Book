import { useLayoutEffect, useRef, useState } from 'react';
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
    const formRef = useRef(null);
    const [error, setError] = useState(null);
    const showUrlHint = book && !isHttpsResourceUrl(book.url);

    useLayoutEffect(() => {
        if (error?.field) formRef.current.elements.namedItem(error.field).focus();
    }, [error]);

    function fieldProps(name, hintId) {
        const invalid = error?.field === name;
        return {
            name,
            'aria-invalid': invalid || undefined,
            'aria-describedby': [hintId, invalid && 'book-field-error'].filter(Boolean).join(' ') || undefined,
            onChange: () => { if (invalid) setError(null); },
        };
    }

    function fieldError(name) {
        return error?.field === name && (
            <p id="book-field-error" className={style.error} role="alert">{error.message}</p>
        );
    }

    async function submit(event) {
        event.preventDefault();
        if (submitting) return;
        const form = new FormData(event.currentTarget);
        const title = form.get('title').trim();
        const url = form.get('url').trim();
        const additionalInfo = form.get('additionalInfo').trim();
        const selectedFile = form.get('image');
        const image = selectedFile?.name ? selectedFile : null;

        if (!title || title.length > fieldLimits.title) {
            return setError({ field: 'title', message: 'Enter a title of 1 to 300 characters.' });
        }
        if (url.length > fieldLimits.url) {
            return setError({ field: 'url', message: 'Use up to 2048 characters for the URL.' });
        }
        if (!isHttpsResourceUrl(url)) {
            return setError({ field: 'url', message: 'Enter a valid HTTPS resource URL without a username or password.' });
        }
        if (!additionalInfo || additionalInfo.length > fieldLimits.additionalInfo) {
            return setError({ field: 'additionalInfo', message: 'Enter a description of 1 to 12000 characters.' });
        }
        if (image && (!allowedCoverTypes.includes(image.type) || image.size > 2 * 1024 * 1024)) {
            return setError({ field: 'image', message: 'Choose a JPEG, PNG or WebP file up to 2 MiB.' });
        }

        setError(null);
        setSubmitting(true);
        try {
            const fields = { title, url, additionalInfo, image };
            if (book) await editBook(book._id, fields);
            else await addBook(fields);
            navigate('/my-submissions', {
                state: { notice: book ? 'Changes saved and sent for review.' : 'Book submitted for review.' },
            });
        } catch (requestError) {
            setError({ message: requestError.message });
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <div className={book ? style.main : `${style.main} ${style['photo-background']}`}>
            <form ref={formRef} className={style.form} onSubmit={submit} aria-busy={submitting}>
                <h1>{book ? 'Edit submission' : 'Suggest a book'}</h1>
                <p>{book ? 'Saving sends this book back for review.' : 'Share a programming book or learning resource with the community.'}</p>
                <fieldset disabled={submitting}>
                    <label htmlFor="book-title">Title</label>
                    <input id="book-title" {...fieldProps('title')} defaultValue={book?.title} required />
                    {fieldError('title')}

                    <label htmlFor="book-url">Resource URL</label>
                    <input id="book-url" type="url" defaultValue={book?.url} placeholder="https://…"
                        {...fieldProps('url', showUrlHint && 'resource-url-hint')} required />
                    {fieldError('url')}
                    {showUrlHint && (
                        <small id="resource-url-hint">Replace the existing address with a valid HTTPS URL before saving.</small>
                    )}

                    <label htmlFor="book-description">Description</label>
                    <textarea id="book-description" {...fieldProps('additionalInfo')} defaultValue={book?.additionalInfo} rows={5} required />
                    {fieldError('additionalInfo')}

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
                    <input id="book-cover" {...fieldProps('image', 'cover-hint')} type="file" accept={allowedCoverTypes.join(',')} required={!book} />
                    {fieldError('image')}
                    <small id="cover-hint">{coverHint}</small>
                </fieldset>
                {error && !error.field && <p className={style.error} role="alert">{error.message}</p>}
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
