import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';

import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faDev } from '@fortawesome/free-brands-svg-icons';

import style from './Header.module.css';
import { AuthContext } from '../../contexts/authContext';
import { ThemeToggle } from '../ThemeButton/ThemeButton';

export const Header = () => {
    const { isLog, role, email } = useContext(AuthContext);
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const headerRef = useRef(null);
    const menuToggleRef = useRef(null);

    useLayoutEffect(() => {
        const header = headerRef.current;
        const rootStyle = document.documentElement.style;
        const updateOffset = () => {
            rootStyle.setProperty('--sticky-header-height', `${Math.ceil(header.getBoundingClientRect().height) + 8}px`);
        };

        updateOffset();
        const observer = new ResizeObserver(updateOffset);
        observer.observe(header);
        return () => {
            observer.disconnect();
            rootStyle.removeProperty('--sticky-header-height');
        };
    }, []);

    const handleMenuKeyDown = (event) => {
        if (event.key !== 'Escape' || !isMenuOpen || !menuToggleRef.current?.offsetWidth) return;
        setIsMenuOpen(false);
        menuToggleRef.current.focus();
    };

    const colorLink = (name, link) => {
        return (
            <NavLink
                onClick={() => setIsMenuOpen(false)}
                style={({ isActive }) => ({
                    color: isActive ? 'var(--accent-color)' : 'var(--text-color)',
                })}
                to={link}
            >
                {name}
            </NavLink>
        );
    };

    return (
        <header ref={headerRef} className={style['header']} onKeyDown={handleMenuKeyDown}>
            <nav className={style['nav-bar']}>
                <Link to="/" onClick={() => setIsMenuOpen(false)}>
                    Dev-Book
                    <div className={style['flav-icon']}>
                        <FontAwesomeIcon icon={faDev} />
                    </div>
                </Link>
                <button
                    ref={menuToggleRef}
                    type="button"
                    className={style['menu-toggle']}
                    onClick={() => setIsMenuOpen(!isMenuOpen)}
                    aria-label={isMenuOpen ? 'Close menu' : 'Open menu'}
                    aria-expanded={isMenuOpen}
                    aria-controls="main-navigation"
                >
                    {isMenuOpen ? '✕' : '☰'}
                </button>

                <ul
                    id="main-navigation"
                    role="list"
                    className={`${style['ul-list']} ${
                        isMenuOpen ? style['menu-open'] : ''
                    }`}
                >
                    <li className={style['li-element']}>
                        {colorLink('Home', '/')}
                    </li>

                    <li className={style['li-element']}>
                        {colorLink('Catalog', '/catalog')}
                    </li>

                    {isLog && (
                        <>
                            <li className={style['li-element']}>
                                {colorLink('Add Book', '/create-books')}
                            </li>
                            <li className={style['li-element']}>
                                {colorLink('My Submissions', '/my-submissions')}
                            </li>
                            {role === 'admin' && (
                                <li className={style['li-element']}>
                                    {colorLink('Admin', '/admin')}
                                </li>
                            )}
                            <li className={style['li-element']}>
                                {colorLink('Logout', '/logout')}
                            </li>
                        </>
                    )}
                    {!isLog && (
                        <>
                            <li className={style['li-element']}>
                                {colorLink('Login', '/login')}
                            </li>

                            <li className={style['li-element']}>
                                {colorLink('Register', '/register')}
                            </li>
                        </>
                    )}
                    {isLog && email && (
                        <li className={style['li-element']}>
                            <span className={style['user-email']} title={email}>
                                {email}
                            </span>
                        </li>
                    )}
                    <li>
                        <ThemeToggle />
                    </li>
                </ul>
            </nav>
        </header>
    );
};
