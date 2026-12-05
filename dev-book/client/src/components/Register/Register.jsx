import { useContext, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';

import { AuthContext } from '../../contexts/authContext';
import {
    EMAIL_PATERN,
    MAX_LENGTH_PASSWORD,
    PASSWORD_PATERN,
} from '../../constants/constants';
import * as userService from '../../../service/userService';
import { PasswordField } from '../AuthForm/PasswordField';
import style from '../AuthForm/AuthForm.module.css';

export const Register = () => {
    const { isLog } = useContext(AuthContext);
    const [error, setError] = useState(false);
    const navigate = useNavigate();
    const [register, setRegister] = useState({
        email: '',
        password: '',
        confirmPassword: '',
    });
    if (isLog) {
        // navigate('/');
        return <Navigate to="/" replace />;
    }

    const onChange = (e) => {
        const { name, value } = e.target;
        setRegister((prevRegister) => ({
            ...prevRegister,
            [name]: value,
        }));
    };

    const checkPasswordStrength = (password) => {
        // Check for length
        if (!PASSWORD_PATERN.test(password)) {
            // If password does not match the pattern, return 0
            return 0;
        }
        // Otherwise, return the length of the password
        return password.length;
    };

    const onSubmitHandler = async (e) => {
        e.preventDefault();
        const { email, password, confirmPassword } = register;

        // Check for empty fields
        if (!email || !password || !confirmPassword) {
            // Setting an error message if either field is empty
            setError('Please fill in all fields.');
            return;
        }

        // Email validation
        if (email.length > 254 || !EMAIL_PATERN.test(email)) {
            setError('Please enter a valid email address.');
            return;
        }

        // Check if password and confirm password match
        if (password !== confirmPassword) {
            setError('Passwords  do not match.');
            return;
        }
        if (new TextEncoder().encode(password).length > 72) {
            setError('Password must be at most 72 UTF-8 bytes.');
            return;
        }

        const passwordStrength = checkPasswordStrength(password);
        if (passwordStrength < MAX_LENGTH_PASSWORD) {
            setError(
                'Password should be at least 8 characters long\nand contain a mix of letters, numbers, and special characters.',
            );
            return;
        }

        try {
            // Check if user already exists with the same email
            await userService.register(register);

            // Redirect to login page after successful registration
            navigate('/login');
        } catch (error) {
            // Handle registration failure
            setError(error.message);
        }
    };

    return (
        <div className={style.page}>
            <form onSubmit={onSubmitHandler} className={style.form}>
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
                        maxLength={254}
                        placeholder="Email..."
                        required
                    />
                </div>

                <PasswordField id="password" label="Password" name="password"
                    value={register.password} onChange={onChange}
                    placeholder="Password..." autoComplete="new-password" required />
                <PasswordField id="confirmPassword" label="Confirm password" name="confirmPassword"
                    value={register.confirmPassword} onChange={onChange}
                    placeholder="Confirm password..." autoComplete="new-password" required />
                {error && <p className={style.error} role="alert">{error}</p>}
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
