import { Link } from 'react-router-dom';
import style from './Home.module.css';

export const Home = () => {
    return (
        <div className={style['home-page']}>
            <img
                className={style['home-photo']}
                src="/img/optimized/home-1440.webp"
                srcSet="/img/optimized/home-960.webp 960w, /img/optimized/home-1440.webp 1440w, /img/optimized/home-1920.webp 1920w, /img/optimized/home-2560.webp 2560w"
                sizes="(max-width: 600px) max(100vw, 150svh), max(100vw, calc(150svh - 126px))"
                width="1440"
                height="960"
                {...{ fetchpriority: 'high' }}
                alt=""
            />
            <h1 className={style['home-title']}>Welcome to DEV-Book</h1>
            <Link className={style['books-link']} to="/catalog">
                Explore programming books and resources for developers
            </Link>
        </div>
    );
};
