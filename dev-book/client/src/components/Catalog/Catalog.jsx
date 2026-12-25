import { useEffect, useState } from 'react';

import * as BookService from '../../../service/BookService';
import { CatalogItem } from './CatalogItem/CatalogItem';
import style from './Catalog.module.css';

export const Catalog = () => {
    const [books, setBooks] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        BookService.getAllBooks(controller.signal)
            .then((res) => { if (!controller.signal.aborted) setBooks(res); })
            .catch(() => {
                if (!controller.signal.aborted) setError(true);
            })
            .finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, []);

    const deleteHandler = (bookId) => {
        setBooks((oldBooks) => oldBooks.filter((b) => b._id !== bookId));
    };

    return (
        <div className={style['container']}>
            <h1 className={style.heading}>Catalog</h1>
            {loading && (
                <div className={style['loading']} role="status">
                    <div className={style['spinner']}></div>
                    <h2>Loading books...</h2>
                    <p>The server is starting up. This may take a moment.</p>
                </div>
            )}

            {!loading && error && (
                <h2 className={style['error']} role="alert">
                    Unable to load books. Please try again later.
                </h2>
            )}

            {!loading &&
                !error &&
                books.map((book, index) => (
                    <CatalogItem
                        key={book._id}
                        {...book}
                        imageLoading={index < 2 ? 'eager' : 'lazy'}
                        deleteHandler={deleteHandler}
                    />
                ))}

            {!loading && !error && books.length === 0 && (
                <h2 className={style['error']}>No books available yet.</h2>
            )}
        </div>
    );
};
