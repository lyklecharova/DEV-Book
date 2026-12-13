import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import * as BookService from '../../../service/BookService';
import { getBookCover } from '../../utils/bookCovers';
import { BookCover } from '../BookCover/BookCover';
import { isHttpsResourceUrl } from '../../utils/resourceUrl';
import { BookActions } from '../BookActions/BookActions';
import style from './BookDetails.module.css';

export const BookDetails = () => {
    const [book, setBook] = useState(null);
    const [loading, setLoading] = useState(true);
    const { bookId } = useParams();
    const navigate = useNavigate();
    const [deleteError, setDeleteError] = useState('');

    useEffect(() => {
        const controller = new AbortController();

        setLoading(true);
        setBook(null);
        setDeleteError('');
        BookService.getOneBook(bookId, controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) {
                    setBook(result);
                }
            })
            .catch(() => {
                if (!controller.signal.aborted) {
                    setBook(null);
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            });
        return () => controller.abort();
    }, [bookId]);

    const cover = getBookCover(book?.image);

    return (
        <section className={style.page}>
            <Link className={style.back} to="/catalog">Back to catalog</Link>
            {loading && <p role="status">Loading book...</p>}
            {!loading && !book && <p role="alert">Book not found or could not be loaded.</p>}
            {!loading && book && (
                <article className={style.details}>
                    <div className={style.cover}>
                        <BookCover
                            className={style['details-image']}
                            bookId={book._id}
                            image={book.image}
                            managedCover={book.managedCover}
                            width={cover.width}
                            height={cover.height}
                            style={cover.width ? { '--cover-ratio': cover.width / cover.height } : undefined}
                            {...{ fetchpriority: 'high' }}
                            alt={book.title || 'Book cover'}
                        />
                    </div>
                    <div className={style.content}>
                        <h1>{book.title}</h1>
                        <p className={style.description}>{book.additionalInfo}</p>
                        <div className={style.actions}>
                            {isHttpsResourceUrl(book.url) && (
                                <a
                                    href={book.url}
                                    className={style.primary}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    Visit resource
                                </a>
                            )}
                            <BookActions
                                bookId={book._id}
                                ownerId={book.ownerId}
                                onDeleted={() => navigate('/catalog', { replace: true })}
                                onError={(error) => setDeleteError(error.message)}
                                classes={{ group: style.actions, edit: style.secondary, remove: style.danger }}
                            />
                        </div>
                        {deleteError && <p className={style.error} role="alert">{deleteError}</p>}
                    </div>
                </article>
            )}
        </section>
    );
};
