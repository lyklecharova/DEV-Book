import { Routes, Route, matchPath, useLocation } from 'react-router-dom';
import { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react';

import { AuthContext } from './contexts/authContext';
import { clearSession, readSession } from '../service/session';
import AuthGuard from './components/guards/AuthGuard';
import AdminGuard from './components/guards/AdminGuard';
import { AdminDashboard } from './components/Admin/AdminDashboard';

import { Home } from './components/Home/Home';
import { Header } from './components/Header/Header';
import { Catalog } from './components/Catalog/Catalog';
import { CreateBook } from './components/Create/CreateBook';
import { EditBook } from './components/EditBook/EditBook';
import { MySubmissions } from './components/MySubmissions/MySubmissions';
import { BookDetails } from './components/BookDetails/BookDetails';

import { Footer } from './components/Footer/Footer';
import { ErrorPage } from './components/ErrorPage/ErrorPage';

import { Login } from './components/Login/Login';
import { Register } from './components/Register/Register';
import { Logout } from './components/Logout/Logout';

const pageTitles = {
    '/': 'Home',
    '/catalog': 'Catalog',
    '/books/:bookId': 'Book details',
    '/login': 'Login',
    '/register': 'Register',
    '/logout': 'Logout',
    '/admin': 'Admin dashboard',
    '/create-books': 'Suggest a book',
    '/my-submissions': 'My submissions',
    '/books/:bookId/edit': 'Edit submission',
};

function App() {
    const { pathname } = useLocation();
    const mainRef = useRef(null);
    const previousPath = useRef(pathname);
    const route = Object.keys(pageTitles).find((path) => matchPath(path, pathname));
    const title = pageTitles[route] ?? '404 — Page not found';

    useLayoutEffect(() => {
        document.title = `${title} | DEV-Book`;
        if (previousPath.current !== pathname) {
            previousPath.current = pathname;
            mainRef.current.focus({ preventScroll: true });
            window.scrollTo({ top: 0, behavior: 'instant' });
        }
    }, [pathname, title]);

    const [{ auth, sessionVersion }, setSession] = useState(() => ({
        auth: readSession(),
        sessionVersion: 0,
    }));

    const isAuthenticated = useCallback((info) => {
        setSession((previous) => ({
            auth: info,
            sessionVersion: previous.sessionVersion + 1,
        }));
    }, []);
    useEffect(() => {
        const handleUnauthorized = () => {
            clearSession();
            isAuthenticated(null);
        };
        const syncSession = (event) => {
            if (event.storageArea === localStorage && (event.key === 'UserInfo' || event.key === null)) {
                isAuthenticated(readSession());
            }
        };

        window.addEventListener('auth:unauthorized', handleUnauthorized);
        window.addEventListener('storage', syncSession);

        return () => {
            window.removeEventListener('auth:unauthorized', handleUnauthorized);
            window.removeEventListener('storage', syncSession);
        };
    }, [isAuthenticated]);

    const value = {
        email: auth?.email ?? null,
        userId: auth?.userId ?? null,
        role: auth?.role ?? 'user',
        isLog: !!(auth?.email && auth?.token),
        sessionVersion,
        isAuthenticated,
    };

    return (
        <AuthContext.Provider value={value}>
            <Header />
            <main ref={mainRef} tabIndex={-1} aria-label={title}>
                <Routes>
                    <Route path="/" element={<Home />} />
                    <Route path="/catalog" element={<Catalog />} />
                    <Route path="/books/:bookId" element={<BookDetails />} />
                    <Route path="/login" element={<Login />} />
                    <Route path="/register" element={<Register />} />
                    <Route path="/logout" element={<Logout />} />
                    <Route element={<AdminGuard key={sessionVersion} />}>
                        <Route path="/admin" element={<AdminDashboard />} />
                    </Route>

                    <Route path="*" element={<ErrorPage />} />

                    <Route element={<AuthGuard key={sessionVersion} />}>
                        <Route path="/create-books" element={<CreateBook />} />
                        <Route path="/my-submissions" element={<MySubmissions />} />
                        <Route
                            path="/books/:bookId/edit"
                            element={<EditBook />}
                        />
                    </Route>
                </Routes>
            </main>
            <Footer />
        </AuthContext.Provider>
    );
}
export default App;
