import { useContext, useEffect, useRef, useState } from 'react';
import { bookCoverUrl, fetchBookCover } from '../../../service/BookService';
import { AuthContext } from '../../contexts/authContext';
import { getBookCover, recoverBookCover } from '../../utils/bookCovers';

function ProtectedCover({ bookId, loading, ...props }) {
    const [preview, setPreview] = useState(null);
    const imageRef = useRef(null);
    useEffect(() => {
        const controller = new AbortController();
        let objectUrl;
        const load = () => {
            fetchBookCover(bookId, controller.signal).then((blob) => {
                if (controller.signal.aborted) return;
                objectUrl = URL.createObjectURL(blob);
                setPreview(objectUrl);
            }).catch(() => {
                // Keep the placeholder when the cover cannot be retrieved.
            });
        };
        let observer;
        if (loading === 'lazy' && typeof IntersectionObserver !== 'undefined') {
            observer = new IntersectionObserver(([entry]) => {
                if (!entry.isIntersecting || controller.signal.aborted) return;
                observer.disconnect();
                load();
            }, { rootMargin: '200px' });
            observer.observe(imageRef.current);
        } else {
            load();
        }
        return () => {
            observer?.disconnect();
            controller.abort();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [bookId, loading]);

    return <img {...props} ref={imageRef} src={preview || getBookCover().src} onError={recoverBookCover} />;
}

export function BookCover({ bookId, image, managedCover, authenticated, ...props }) {
    const { isLog, sessionVersion } = useContext(AuthContext);
    if (managedCover && authenticated) {
        return isLog
            ? <ProtectedCover key={`${sessionVersion}:${bookId}`} bookId={bookId} {...props} />
            : <img {...props} src={getBookCover().src} />;
    }

    const src = managedCover ? bookCoverUrl(bookId) : getBookCover(image).src;
    return <img {...props} src={src} onError={(event) => recoverBookCover(event, image)} />;
}
