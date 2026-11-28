import React from 'react';
import { Link } from 'react-router-dom';
import { BookActions } from '../../BookActions/BookActions';
import style from './CatalogItem.module.css';

export const CatalogItem = React.memo(
    ({
        // using for optimization
        _id,
        title,
        image,
        additionalInfo = '',
        ownerId,
        deleteHandler,
    }) => {
        return (
            <div className={style['items']}>
                <article className={style['card']}>
                    <img
                        className={style['items-image']}
                        src={image || '/book-covers/no-cover.svg'}
                        alt={title}
                        onError={(event) => {
                            event.currentTarget.onerror = null;
                            event.currentTarget.src =
                                '/book-covers/no-cover.svg';
                        }}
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
                        <BookActions
                            bookId={_id}
                            ownerId={ownerId}
                            onDeleted={deleteHandler}
                            classes={{ group: style['content-btn'], edit: style['items-edit'], remove: style['delete-button'] }}
                        />
                        <Link className={style['details-button']} to={`/books/${_id}`}>
                            View details
                        </Link>
                    </div>
                </article>
            </div>
        );
    },
);
CatalogItem.displayName = 'CatalogItem';
