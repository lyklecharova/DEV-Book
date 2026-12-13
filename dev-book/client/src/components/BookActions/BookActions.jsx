import { useContext, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { AuthContext } from '../../contexts/authContext';
import { deleteBook } from '../../../service/BookService';

export function BookActions({ bookId, ownerId, onDeleted, onError, classes }) {
    const { userId } = useContext(AuthContext);
    const pending = useRef(false);
    const [deleting, setDeleting] = useState(false);
    if (!userId || userId !== ownerId) return null;

    async function handleDelete() {
        if (pending.current || !window.confirm('Are you sure you want to delete this book?')) return;
        pending.current = true;
        setDeleting(true);
        try {
            await deleteBook(bookId);
            onDeleted(bookId);
        } catch (error) {
            onError?.(error);
        } finally {
            pending.current = false;
            setDeleting(false);
        }
    }

    return (
        <div className={classes.group}>
            <Link className={classes.edit} to={`/books/${bookId}/edit`}>Edit</Link>
            <button className={classes.remove} type="button" disabled={deleting} onClick={handleDelete}>Delete</button>
        </div>
    );
}
