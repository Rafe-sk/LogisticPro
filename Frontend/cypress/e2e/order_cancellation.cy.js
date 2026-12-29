// Cypress E2E: Order cancellation
const TEST_PASSWORD = `Test-${Date.now()}-${Math.random().toString(36).slice(2)}`

describe('Order Cancellation', () => {
  const TEST_EMAIL = `cypress_cancel_${crypto.randomUUID()}@example.test`

  it('creates an order then cancels it from Orders page', () => {
    // Register + profile
    cy.visit('/register')
    cy.get("input[name='email']").type(TEST_EMAIL)
    cy.get("input[name='password']").type(TEST_PASSWORD, { log: false })
    cy.get('#register-btn').click()
    cy.get("input[name='name']").type('Cancellation customer')
    cy.get("input[name='phone']").type('9001110000')
    cy.get('#profile-submit').click()
    cy.url().should('include', '/dashboard')
    cy.get('#dashboard-create-order', { timeout: 10000 }).should('be.visible').click()
    cy.get('#pickup-contact').type('9001110001')
    cy.get('#pickup-address').type('Cancel St 1')
    cy.get('#pickup-city').type('City')
    cy.get('#pickup-pincode').type('400001')
    cy.get('#pickup-state').type('State')
    cy.get('#pickup-next-btn').click()

    cy.get('#delivery-contact').type('9001110002')
    cy.get('#delivery-address').type('Cancel Ave 2')
    cy.get('#delivery-city').type('City')
    cy.get('#delivery-pincode').type('400002')
    cy.get('#delivery-state').type('State')
    cy.get('#delivery-next-btn').click()

    cy.get('#parcel-weight').type('1')
    cy.get('#parcel-next-btn').click()

    // On payment, submit to place order
    cy.get('#submit-payment-btn').click()
    cy.get('#booking-confirmed').should('be.visible')
    cy.contains('a', /^TRK[a-f0-9]{32}$/).invoke('text').then((reference) => {
      cy.get('#profile-orders-tab').click()
      cy.contains('a', reference).click()
      cy.contains('button', /^Cancel order$/).click()
      cy.get('dialog[open]').contains('button', /^Cancel shipment$/).click()
      cy.contains('span', /^Cancelled$/).should('be.visible')
      cy.reload()
      cy.contains('span', /^Cancelled$/).should('be.visible')
      cy.contains('span', /^Payment voided$/).should('be.visible')
      cy.contains('button', /^Cancel order$/).should('not.exist')
    })
  })

})