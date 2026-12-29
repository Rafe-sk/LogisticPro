// Cypress E2E: Password reset flow
const ORIGINAL_PASSWORD = `Test-${Date.now()}-${Math.random().toString(36).slice(2)}`
const NEW_PASSWORD = `Test-${Date.now()}-${Math.random().toString(36).slice(2)}`

describe('Password Reset Flow', () => {
  const TEST_EMAIL = `cypress_reset_${crypto.randomUUID()}@example.test`

  it('requests a reset token and resets the password then logs in', () => {
    // Register user
    cy.visit('/register')
    cy.get("input[name='email']").type(TEST_EMAIL)
    cy.get("input[name='password']").type(ORIGINAL_PASSWORD, { log: false })
    cy.get('#register-btn').click()

    // Go to Forgot Password
    cy.visit('/forgot-password')
    cy.get('input[type="email"]').type(TEST_EMAIL)
    cy.contains('button', 'Send Reset Link').click()

    // Retrieve the email through the isolated mailbox.
    cy.contains('Check your email').should('be.visible')
    cy.task('recoveryLink', TEST_EMAIL, { log: false }).then((link) => {
      cy.visit(link, { log: false })
      cy.get("input[type='password']").first().type(NEW_PASSWORD, { log: false })
      cy.get("input[type='password']").last().type(NEW_PASSWORD, { log: false })
      cy.contains('button', 'Reset Password').click()

      // Should show success and redirect to login
      cy.contains('h1', 'Password reset successfully').should('be.visible')
      cy.get('#reset-sign-in').click()

      // Login with new password
      cy.get("input[name='email']").type(TEST_EMAIL)
      cy.get("input[name='password']").type(NEW_PASSWORD, { log: false })
      cy.get('#login-btn').click()
      cy.url().should('include', '/dashboard')
    })
  })

})