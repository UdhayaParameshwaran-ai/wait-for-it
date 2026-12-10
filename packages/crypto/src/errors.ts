/** Decryption failed: wrong key, wrong item, or damaged data. Says nothing more on purpose. */
export class CryptoError extends Error {
  constructor(message = "Could not decrypt: wrong key or damaged data.") {
    super(message);
    this.name = "CryptoError";
  }
}

export class WrongPasswordError extends CryptoError {
  constructor() {
    super("The vault password is not correct.");
    this.name = "WrongPasswordError";
  }
}

export class InvalidRecoveryCodeError extends CryptoError {
  constructor(message = "That recovery code is not valid. Check it and try again.") {
    super(message);
    this.name = "InvalidRecoveryCodeError";
  }
}

/** The unlock date has not come yet. */
export class TooEarlyError extends Error {
  constructor(readonly unlockAt: Date) {
    super(`This can be opened from ${unlockAt.toISOString()}.`);
    this.name = "TooEarlyError";
  }
}
