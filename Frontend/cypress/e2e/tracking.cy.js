// Cypress E2E: Tracking flow
const TEST_PASSWORD = `Test-${Date.now()}-${Math.random().toString(36).slice(2)}`

describe('Tracking Flow', () => {
  const TEST_EMAIL = `cypress_tracking_${crypto.randomUUID()}@example.test`
  const TEST_USER = { name: 'Tracker', phone: '9009009000' }

  it('creates an order and verifies tracking results page', () => {
    // Register + profile
    cy.visit('/register')
    cy.get("input[name='email']").type(TEST_EMAIL)
    cy.get("input[name='password']").type(TEST_PASSWORD, { log: false })
    cy.get('#register-btn').click()
    cy.get("input[name='name']").type(TEST_USER.name)
    cy.get("input[name='phone']").type(TEST_USER.phone)
    cy.get('#profile-role').should('have.value', 'User / Customer')
    cy.get('#profile-submit').click()

    // Create order and go through wizard (fill minimal required fields)
    cy.get('#dashboard-create-order').click()
    cy.get('#pickup-contact').type('9000000001')
    cy.get('#pickup-address').type('1 Track Ln')
    cy.get('#pickup-city').type('City')
    cy.get('#pickup-pincode').type('400001')
    cy.get('#pickup-state').type('State')
    cy.get('#pickup-next-btn').click()

    cy.get('#delivery-contact').type('9000000002')
    cy.get('#delivery-address').type('2 Track Ave')
    cy.get('#delivery-city').type('City')
    cy.get('#delivery-pincode').type('400002')
    cy.get('#delivery-state').type('State')
    cy.get('#delivery-next-btn').click()

    cy.get('#parcel-weight').type('0.5')
    cy.get('#parcel-next-btn').click()

    cy.get('#submit-payment-btn').should('be.enabled').click()
    cy.contains('a', /^TRK[a-f0-9]{32}$/).invoke('text').then((reference) => {
      cy.request('POST', '/api/user/logout')
      cy.visit('/')
      cy.get('input[placeholder="Tracking reference"]').type(reference)
      cy.contains('button', 'Track shipment').click()
      cy.url().should('include', '/tracking')
      cy.contains(reference).should('be.visible')
      cy.contains('section[aria-label="Tracking reference and status"] span', /^Confirmed$/).should('be.visible')
      cy.contains('Shipment history').should('be.visible')
    })
  })

})