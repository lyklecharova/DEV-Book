import { Link } from 'react-router-dom';
import style from './ErrorPage.module.css';
export const ErrorPage = () => {
    return (
        <div className={style['error']}>
            <h1>404 — Page not found</h1>
            <Link to="/catalog">Back to catalog</Link>
            <img className={style['error-image']} src="/img/404-2.png" alt="" />
        </div>
    );
};
