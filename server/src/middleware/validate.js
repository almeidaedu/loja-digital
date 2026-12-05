const { validationResult } = require('express-validator');

// Fecha a lista de regras do express-validator: 422 com o primeiro erro e o
// campo dele, para o front marcar o input certo. Formato único da API:
// `{ message, field }`.
function validate(req, res, next) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return next();
  const [first] = errors.array();
  return res.status(422).json({ message: first.msg, field: first.path });
}

// CPF com os dois dígitos verificadores. Aceita com ou sem pontuação.
function isCpf(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  const check = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += Number(digits[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]);
}

module.exports = { validate, isCpf };
