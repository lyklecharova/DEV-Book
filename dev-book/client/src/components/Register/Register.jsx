import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';

import { AuthContext } from '../../contexts/authContext';
import { EMAIL_PATERN, PASSWORD_PATERN } from '../../constants/constants';
import * as userService from '../../../service/userService';
import { PasswordField } from '../AuthForm/PasswordField';
import style from '../AuthForm/AuthForm.module.css';

function passwordError(password) {
    if (new TextEncoder().encode(password).length > 72) {
        return 'Use at most 72 UTF-8 bytes. Some characters use more than one byte.';
    }
    if (PASSWORD_PATERN.test(password)) return '';

    const missing = [];
    if (password.length < 8) missing.push('at least 8 characters');
    if (!/[A-Z]/.test(password)) missing.push('an uppercase letter (A–Z)');
    if (!/[a-z]/.test(password)) missing.push('a lowercase letter (a–z)');
    if (!/[0-9]/.test(password)) missing.push('a number (0–9)');
    if (!/[#?!@$%^&*-]/.test(password)) missing.push('a special character (#?!@$%^&*-)');
    if (!missing.length) return 'Remove line breaks from your password.';
    return `Your password needs ${missing.join(', ')}.`;
}

export const Register = () => {
    const { isLog } = useContext(AuthContext);
    const formRef = useRef(null);
    const [error, setError] = useState(null);
    const navigate = useNavigate();
    const [register, setRegister] = useState({
        email: '',
        password: '',
        confirmPassword: '',
    });
    useLayoutEffect(() => {
        if (error?.field) formRef.current.elements.namedItem(error.field).focus();
    }, [error]);

    if (isLog) {
        return <Navigate to="/" replace />;
    }

    const onChange = (e) => {
        const { name, value } = e.target;
        if (error && (!error.field || error.field === name ||
            (error.field === 'confirmPassword' && name === 'password'))) {
            setError(null);
        }
        setRegister((prevRegister) => ({
            ...prevRegister,
            [name]: value,
        }));
    };

    const onSubmitHandler = async (e) => {
        e.preventDefault();
        const { email, password, confirmPassword } = register;

        // Check for empty fields
        if (!email || !password || !confirmPassword) {
            // Setting an error message if either field is empty
            setError({ message: 'Please fill in all fields.' });
            return;
        }

        // Email validation
        if (email.length > 254 || !EMAIL_PATERN.test(email)) {
            setError({ field: 'email', message: 'Please enter a valid email address.' });
            return;
        }

        const message = passwordError(password);
        if (message) {
            setError({ field: 'password', message });
            return;
        }

        if (password !== confirmPassword) {
            setError({ field: 'confirmPassword', message: 'Passwords do not match.' });
            return;
        }

        setError(null);
        try {
            // Check if user already exists with the same email
            await userService.register(register);

            // Redirect to login page after successful registration
            navigate('/login');
        } catch (error) {
            // Handle registration failure
            setError({ message: error.message });
        }
    };

    return (
        <div className={style.page}>
            <form ref={formRef} onSubmit={onSubmitHandler} className={style.form}>
                <h1>Register</h1>
                <div className={style.field}>
                    <label htmlFor="email">
                        Email:
                    </label>
                    <input
                        type="email"
                        id="email"
                        name="email"
                        value={register.email}
                        onChange={onChange}
                        autoComplete="email"
                        aria-invalid={error?.field === 'email' || undefined}
                        aria-describedby={error?.field === 'email' ? 'register-error' : undefined}
                        maxLength={254}
                        placeholder="Email..."
                        required
                    />
                </div>

                <div className={style.passwordGroup}>
                    <PasswordField id="password" label="Password" name="password"
                        value={register.password} onChange={onChange}
                        aria-invalid={error?.field === 'password' || undefined}
                        aria-describedby={error?.field === 'password' ? 'password-error' : 'password-requirements'}
                        placeholder="Password..." autoComplete="new-password" required />
                    {error?.field === 'password' ? (
                        <small id="password-error" className={style.error} role="alert">{error.message}</small>
                    ) : (
                        <small id="password-requirements" className={style.passwordHint}>
                            At least 8 characters, including uppercase, lowercase, a number and a special character.
                        </small>
                    )}
                </div>
                <PasswordField id="confirmPassword" label="Confirm password" name="confirmPassword"
                    value={register.confirmPassword} onChange={onChange}
                    aria-invalid={error?.field === 'confirmPassword' || undefined}
                    aria-describedby={error?.field === 'confirmPassword' ? 'register-error' : undefined}
                    placeholder="Confirm password..." autoComplete="new-password" required />
                {error && error.field !== 'password' && (
                    <p id="register-error" className={style.error} role="alert">{error.message}</p>
                )}
                <input
                    type="submit"
                    value="Register"
                    className={style['form-button']}
                />
                <p className={style['account-link']}>
                    Already have an account? <Link to="/login">Sign in</Link>
                </p>
            </form>
        </div>
    );
};
