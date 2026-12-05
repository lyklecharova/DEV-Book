import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

import { getMyBooks } from '../../../service/BookService';
import style from './MySubmissions.module.css';

const statusLabels = {
    pending: 'Awaiting review',
    approved: 'Approved',
    rejected: 'Rejected',
};

export function MySubmissions() {
    const { state } = useLocation();
    const [request, setRequest] = useState(0);
    const [result, setResult] = useState(null);

    useEffect(() => {
        const controller = new AbortController();
        getMyBooks(controller.signal)
            .then((books) => setResult({ books }))
            .catch((error) => {
                if (!controller.signal.aborted) setResult({ error: error.message });
            });
        return () => controller.abort();
    }, [request]);

    function retry() {
        setResult(null);
        setRequest((previous) => previous + 1);
    }

    return (
        <section className={style.page} aria-labelledby="submissions-title">
            <div className={style.heading}>
                <div>
                    <h1 id="submissions-title">My submissions</h1>
                    <p className={style.intro}>Track your submitted resources and their review status.</p>
                </div>
                <Link className={style.action} to="/create-books">Suggest a book</Link>
            </div>
            {state?.notice && <p className={style.notice} role="status">{state.notice}</p>}
            {!result && <p role="status">Loading your submissions…</p>}
            {result?.error && (
                <div className={style.panel}>
                    <p className={style.error} role="alert">{result.error}</p>
                    <button className={style.action} type="button" onClick={retry}>Try again</button>
                </div>
            )}
            {result?.books?.length === 0 && (
                <p className={style.panel}>You haven’t submitted a book yet.</p>
            )}
            {result?.books?.length > 0 && (
                <ul className={style.list} role="list">
                    {result.books.map((book) => (
                        <li className={style.card} key={book._id}>
                            <img
                                src={book.image || '/book-covers/no-cover.svg'}
                                onError={(event) => {
                                    if (!event.currentTarget.src.endsWith('/book-covers/no-cover.svg')) {
                                        event.currentTarget.src = '/book-covers/no-cover.svg';
                                    }
                                }}
                                alt=""
                                loading="lazy"
                            />
                            <div className={style.content}>
                                <span className={style.status} data-status={book.status}>
                                    {statusLabels[book.status] ?? 'Awaiting review'}
                                </span>
                                <h2>{book.title}</h2>
                                <div className={style.actions}>
                                    <Link to={`/books/${book._id}/edit`}>Edit submission</Link>
                                    {book.status === 'approved' && (
                                        <Link to={`/books/${book._id}`}>View in catalog</Link>
                                    )}
                                </div>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
