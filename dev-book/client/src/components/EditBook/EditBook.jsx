import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { getMyBook } from '../../../service/BookService';
import { BookForm } from '../Create/BookForm';
import style from '../Create/CreateBook.module.css';

export const EditBook = () => {
    const { bookId } = useParams();
    const [result, setResult] = useState(null);

    useEffect(() => {
        const controller = new AbortController();
        getMyBook(bookId, controller.signal)
            .then((book) => setResult({ bookId, book }))
            .catch((error) => {
                if (!controller.signal.aborted) setResult({ bookId, error: error.message });
            });
        return () => controller.abort();
    }, [bookId]);

    if (result?.bookId === bookId && result.book) {
        return <BookForm key={bookId} book={result.book} />;
    }

    return (
        <div className={style.main}>
            <div className={style.form}>
                {result?.bookId === bookId
                    ? <p role="alert">{result.error}</p>
                    : <p role="status">Loading your submission…</p>}
                <Link to="/my-submissions">Back to my submissions</Link>
            </div>
        </div>
    );
};
