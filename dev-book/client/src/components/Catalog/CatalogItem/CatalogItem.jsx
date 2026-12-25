import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookActions } from '../../BookActions/BookActions';
import { BookCover } from '../../BookCover/BookCover';
import style from './CatalogItem.module.css';

export const CatalogItem = React.memo(
    ({
        // using for optimization
        _id,
        title,
        image,
        managedCover,
        imageLoading,
        additionalInfo = '',
        ownerId,
        deleteHandler,
    }) => {
        const [deleteFailed, setDeleteFailed] = useState(false);

        return (
            <div className={style['items']}>
                <article className={style['card']}>
                    <BookCover
                        className={style['items-image']}
                        bookId={_id}
                        image={image}
                        managedCover={managedCover}
                        alt={title}
                        loading={imageLoading}
                        decoding={imageLoading === 'lazy' ? 'async' : undefined}
                    />
                    <div className={style['card-details']}>
                        <h2 className={style['items-title']}>{title}</h2>
                        {additionalInfo.length > 50 ? (
                            <div>
                                {/* Show shorter content and extended content on click */}
                                <p className={style['items-description']}>
                                    {`${additionalInfo.slice(0, 150)}${additionalInfo.length > 150 ? '...' : ''}`}
                                </p>
                            </div>
                        ) : (
                            <p className={style['items-description']}>
                                {additionalInfo}
                            </p>
                        )}
                        {deleteFailed && (
                            <p role="alert" className={style.error}>
                                Could not delete “{title}”. Refresh the catalog to check its status.
                            </p>
                        )}
                        <BookActions
                            bookId={_id}
                            ownerId={ownerId}
                            onDeleted={deleteHandler}
                            onError={() => setDeleteFailed(true)}
                            classes={{ group: style['content-btn'], edit: style['items-edit'], remove: style['delete-button'] }}
                        />
                        <Link className={style['details-button']} to={`/books/${_id}`} aria-label={`View details: ${title}`}>
                            View details
                        </Link>
                    </div>
                </article>
            </div>
        );
    },
);
CatalogItem.displayName = 'CatalogItem';
