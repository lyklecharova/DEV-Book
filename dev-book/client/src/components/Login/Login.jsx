import { useState, useContext } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';

import { EMAIL_PATERN } from '../../constants/constants';
import { AuthContext } from '../../contexts/authContext';
import * as userService from '../../../service/userService';
import { PasswordField } from '../AuthForm/PasswordField';
import style from '../AuthForm/AuthForm.module.css';

export const Login = () => {
    const { isLog, isAuthenticated } = useContext(AuthContext);
    const [errorMessage, setErrorMessage] = useState(null);
    const navigate = useNavigate();

    const [login, setLogin] = useState({
        email: '',
        password: '',
    });

    if (isLog) {
        //  navigate('/');
        return <Navigate to="/" />;
    }

    const onChangeHandler = (e) => {
        const { name, value } = e.target;
        setLogin((prevLogin) => ({
            ...prevLogin,
            [name]: value,
        }));
    };

    const onSubmitHandler = async (e) => {
        e.preventDefault();

        // Checking if the email and password fields are empty
        if (login.email === '' || login.password === '') {
            // Setting an error message if either field is empty
            setErrorMessage('Please fill in all fields.');
            return;
        }

        // Email validation using regular expression
        if (!EMAIL_PATERN.test(login.email)) {
            setErrorMessage('Invalid email format');
            return;
        }

        try {
            const loginInformation = await userService.login(login);
            // Assuming loginInformation indicates successful login
            if (loginInformation) {
                localStorage.setItem(
                    'UserInfo',
                    JSON.stringify(loginInformation),
                );
                // Update authentication state
                isAuthenticated(loginInformation);
                // Redirect to homepage after successful login
                navigate('/');
            } else {
                // If loginInformation is null or false, indicating unsuccessful login

                setErrorMessage('Invalid email or password');
            }
        } catch (error) {
            setErrorMessage(error.message);
        }
    };

    return (
        <div className={style.page}>
            <form
                onSubmit={onSubmitHandler}
                method="post"
                className={style.form}
            >
                <h1>Login</h1>
                <div className={style.field}>
                    <label htmlFor="email">
                        Email:
                    </label>
                    <input
                        type="email"
                        id="email"
                        name="email"
                        onChange={onChangeHandler}
                        value={login.email}
                        required={true}
                        autoComplete="email"
                        placeholder="Email..."
                    />
                </div>

                <PasswordField id="password" label="Password" name="password"
                    value={login.password} onChange={onChangeHandler}
                    placeholder="Password..." autoComplete="current-password" required />
                {errorMessage && (
                    <p className={style.error} role="alert">{errorMessage}</p>
                )}

                <input
                    type="submit"
                    value="Login"
                    className={style['form-button']}
                />

                <p className={style['account-link']}>
                    Do not have an account? <Link to="/register">Register now!</Link>
                </p>
            </form>
        </div>
    );
};
