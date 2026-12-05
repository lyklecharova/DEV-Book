import { Routes, Route } from 'react-router-dom';
import { useState, useCallback, useEffect } from 'react';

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

function App() {
    const [auth, setAuth] = useState(() => {
        const token = readSession();
        if (token) {
            const locStToken = token.token;
            const locStrEmail = token.email;
            const locStrId = token.userId;
            const locStrRole = token.role;
            if (locStrEmail && locStToken) {
                return {
                    email: locStrEmail,
                    token: locStToken,
                    userId: locStrId,
                    role: locStrRole ?? 'user',
                };
            }
        }

        return {};
    });

    const isAuthenticated = useCallback((info) => {
        setAuth(info);
    }, []);
    useEffect(() => {
        const handleUnauthorized = () => {
            clearSession();
            setAuth(null);
        };

        window.addEventListener('auth:unauthorized', handleUnauthorized);

        return () => {
            window.removeEventListener('auth:unauthorized', handleUnauthorized);
        };
    }, []);

    const value = {
        email: auth?.email ?? null,
        userId: auth?.userId ?? null,
        role: auth?.role ?? 'user',
        isLog: !!auth?.email,
        isAuthenticated,
    };

    return (
        <AuthContext.Provider value={value}>
            <Header />
            <main>
                <Routes>
                    <Route path="/" element={<Home />} />
                    <Route path="/catalog" element={<Catalog />} />
                    <Route path="/books/:bookId" element={<BookDetails />} />
                    <Route path="/login" element={<Login />} />
                    <Route path="/register" element={<Register />} />
                    <Route path="/logout" element={<Logout />} />
                    <Route element={<AdminGuard />}>
                        <Route path="/admin" element={<AdminDashboard />} />
                    </Route>

                    <Route path="*" element={<ErrorPage />} />

                    <Route element={<AuthGuard />}>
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
