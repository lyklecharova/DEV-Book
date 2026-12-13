import { useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faEye, faEyeSlash } from '@fortawesome/free-solid-svg-icons';
import style from './AuthForm.module.css';

export function PasswordField({ id, label, ...inputProps }) {
    const [visible, setVisible] = useState(false);
    return (
        <div className={style.field}>
            <label htmlFor={id}>{label}</label>
            <div className={style.password}>
                <input {...inputProps} id={id} type={visible ? 'text' : 'password'} />
                <button
                    type="button"
                    aria-controls={id}
                    aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
                    onClick={() => setVisible((current) => !current)}
                >
                    <FontAwesomeIcon icon={visible ? faEyeSlash : faEye} aria-hidden="true" />
                </button>
            </div>
        </div>
    );
}
