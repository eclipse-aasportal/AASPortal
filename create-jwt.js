import jwt from 'jsonwebtoken';
import { UserRole } from 'aas-core';

const token = jwt.sign(
    {
        id: 'john.doe@email.com',
        name: 'John Doe',
        role: UserRole.user,
    },
    'The quick brown fox jumps over the lazy dog.',
);

// eslint-disable-next-line no-undef
console.log(token);
