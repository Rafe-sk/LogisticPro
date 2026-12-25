// Cypress E2E: Create Order (full 4-step wizard)
const TEST_PASSWORD = `Test-${Date.now()}-${Math.random().toString(36).slice(2)}`
const PROFILE = {
  name: 'Cypress Orderer',
  phone: '9012345678',
  role: 'user',
  address: '12 Test Lane',
  city: 'Mumbai',
  pincode: '400001',
  state: 'Maharashtra'
}

describe('Create Order Flow', () => {
  const TEST_EMAIL = `cypress_order_${crypto.randomUUID()}@example.test`

  it('registers, completes profile, creates an order and places payment', () => {
    // Register
    cy.visit('/register')
    cy.contains('h1', 'Create account').should('be.visible')
    cy.get("input[name='email']").type(TEST_EMAIL)
    cy.get("input[name='password']").type(TEST_PASSWORD, { log: false })
    cy.get('#register-btn').click()
    cy.url().should('include', '/profileSetup')

    // Profile setup
    cy.get("input[name='name']").type(PROFILE.name)
    cy.get("input[name='phone']").type(PROFILE.phone)
    cy.get('#profile-role').should('have.value', 'User / Customer')
    cy.get("textarea[name='address']").type(PROFILE.address)
    cy.get("input[name='city']").type(PROFILE.city)
    cy.get("input[name='pincode']").type(PROFILE.pincode)
    cy.get("input[name='state']").type(PROFILE.state)
    cy.get('#profile-submit').click()

    // Should be redirected to home
    cy.url().should('include', '/home')

    // Create Order -> starts order and navigates to /pickup
    cy.intercept('POST', '**/api/order/details').as('lookupOrder')
    cy.get('#hero-create-order').click()
    cy.url().should('include', '/pickup')

    cy.wait('@lookupOrder').its('response.body.orderID').should('match', /^ORD/)
    cy.intercept('POST', '**/api/address/createPickupAddress').as('savePickup')

    // Fill Pickup
    cy.get('#pickup-contact').type('9123456789')
    cy.get('#pickup-address').type('12 Cypress St')
    cy.get('#pickup-city').type('Mumbai')
    cy.get('#pickup-pincode').type('400001')
    cy.get('#pickup-state').type('Maharashtra')
    cy.get('#pickup-next-btn').click()
    cy.wait('@savePickup').then(({ response }) => {
      expect(response.statusCode, response.body.message).to.equal(201)
    })
    cy.url().should('match', /\/delivery\?draft=ORD/)
    cy.reload()
    cy.url().should('match', /\/delivery\?draft=ORD/)

    // Fill Delivery
    cy.get('#delivery-contact').type('9988776655')
    cy.get('#delivery-address').type('34 Delivery Rd')
    cy.get('#delivery-city').type('Delhi')
    cy.get('#delivery-pincode').type('110001')
    cy.get('#delivery-state').type('Delhi')
    cy.get('#delivery-next-btn').click()
    cy.url().should('include', '/parcel')

    // Parcel details
    cy.get('#parcel-weight').type('1.5')
    cy.get('#parcel-description').type('Test parcel')
    cy.get('#parcel-next-btn').click()
    cy.url().should('include', '/payment')

    // Payment - assert price displayed and submit
    cy.contains('₹100.00').should('be.visible')
    cy.get('#submit-payment-btn').should('be.enabled')
    cy.get('#submit-payment-btn').click()

    // Success page
    cy.get('#booking-confirmed').should('be.visible')
    cy.contains('nav[aria-label="Workspace"] a', 'Overview').click()
    cy.contains('section[aria-label="Shipment totals"] span, section[aria-label="Shipment totals"] div', /^Active shipments$/)
      .parent().children().first().should('have.text', '1')
  })

})