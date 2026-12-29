// Verify signup and profile persistence, plus return to a protected route after login.
const TEST_EMAIL    = `cypress_${crypto.randomUUID()}@example.test`
const TEST_PASSWORD = `Test-${Date.now()}-${Math.random().toString(36).slice(2)}`

const PROFILE = {
  name   : 'Cypress Tester',
  phone  : '9123456780',
  role   : 'user',
  address: '456 Cypress Avenue, E2E Nagar',
  city   : 'Pune',
  pincode: '411001',
  state  : 'Maharashtra',
}

describe('Auth Flow', () => {

  // ── Test 1: Register + ProfileSetup + MongoDB verify ─────────────────────
  it('registers a new user, completes ProfileSetup, and verifies MongoDB', () => {

    // 1. Open Register page
    cy.visit('/register')
    cy.contains('h1', 'Create account').should('be.visible')

    // 2. Fill email + password
    cy.get("input[name='email']").type(TEST_EMAIL)
    cy.get("input[name='password']").type(TEST_PASSWORD, { log: false })

    // 3. Click Create Account (id=register-btn)
    cy.get('#register-btn').click()

    // 4. Should redirect to /profileSetup
    cy.url().should('include', '/profileSetup')
    cy.contains('h1', 'Complete your profile').should('be.visible')

    // 5. Fill profile form
    cy.get("input[name='name']").type(PROFILE.name)
    cy.get("input[name='phone']").type(PROFILE.phone)
    cy.get('#profile-role').should('have.value', 'User / Customer')
    cy.get("textarea[name='address']").type(PROFILE.address)
    cy.get("input[name='city']").type(PROFILE.city)
    cy.get("input[name='pincode']").type(PROFILE.pincode)
    cy.get("input[name='state']").type(PROFILE.state)

    // 6. Submit (id=profile-submit, text='Save & Continue →')
    cy.get('#profile-submit').scrollIntoView().click()

    // 7. Wait for backend to write, then verify MongoDB
    cy.url().should('include', '/dashboard')
    cy.task('findUserByEmail', TEST_EMAIL).then((user) => {
      expect(user, `User ${TEST_EMAIL} not found in MongoDB`).to.not.be.null
      expect(user.name).to.equal(PROFILE.name)
      expect(user.phone).to.equal(PROFILE.phone)
      expect(user.city).to.equal(PROFILE.city)
      expect(user.pincode).to.equal(PROFILE.pincode)
      expect(user.state).to.equal(PROFILE.state)
      cy.log(`✅ MongoDB record verified  _id=${user._id}`)
    })
  })

  // ── Test 2: Login ─────────────────────────────────────────────────────────
  it('returns to a protected route after signing in', () => {

    const email = `cypress-login-${crypto.randomUUID()}@example.test`
    cy.request({ method: 'POST', url: '/api/user/register', log: false, followRedirect: false,
      body: { email, password: TEST_PASSWORD } })
    cy.clearCookies()
    cy.visit('/dashboard')
    cy.location('pathname').should('equal', '/login')
    cy.contains('h1', 'Welcome back').should('be.visible')

    // 2. Sign in with the account created for this test
    cy.get("input[name='email']").type(email)
    cy.get("input[name='password']").type(TEST_PASSWORD, { log: false })

    // 3. Click Sign In (id=login-btn)
    cy.get('#login-btn').click()

    // 4. The customer returns to the protected destination
    cy.location('pathname').should('equal', '/dashboard')
    cy.contains('h1', 'Your shipment overview').should('be.visible')
  })

})
