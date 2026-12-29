function postFixture(url, body, log = true) {
  return cy.request({ method: 'POST', url, body, log, followRedirect: false })
}

describe('Assigned shipment and COD', () => {
  it('advances a booked shipment and records collection from the agent dashboard', () => {
    const initials = `agent-ui-${Date.now()}`
    const agent = `${initials}-driver@example.test`
    const password = `Test-${Date.now()}-${Math.random().toString(36).slice(2)}`
    const address = { address: '5 Test Lane', city: 'Pune', state: 'MH', pincode: '411001', contact: '9000000000' }
    postFixture('/api/user/register', { email: `${initials}-customer@example.test`, password }, false)
    postFixture('/api/order/createOrder', {}).its('body.orderID').then((orderID) => {
      postFixture('/api/address/createPickupAddress', { orderID, ...address })
      postFixture('/api/address/createDeliveryAddress', { orderID, ...address })
      postFixture('/api/parcel/createParcel', { orderID, parcelType: 'document', weight: 0.5 })
      postFixture('/api/order/quote', { orderID }).its('body.revision').then((revision) => {
        postFixture('/api/payment/createPayment', { orderID, revision, paymentMethod: 'COD' })
          .its('body.order.trackingReference').as('reference')
      })
      postFixture('/api/user/register', { email: agent, password }, false)
      cy.task('assignDemoAgent', { email: agent, orderID })
    })
    postFixture('/api/user/login', { email: agent, password }, false)
    cy.visit('/agent')
    cy.get('nav[aria-label="Workspace"]').within(() => {
      cy.get('a').should('have.length', 2)
      cy.contains('a', 'Assignments').should('be.visible')
      cy.contains('a', 'Account settings').should('be.visible')
    })
    cy.contains('button', 'Mark picked up').click()
    cy.contains('button', 'Mark in transit').click()
    cy.contains('button', 'Mark delivered').should('be.disabled')
    cy.contains('I collected').find('input').check()
    cy.contains('button', 'Mark delivered').click()
    cy.contains('Cash collected').should('be.visible')
    cy.reload()
    cy.contains('Cash collected').should('be.visible')
    cy.get('@reference').then((reference) => {
      cy.visit(`/tracking?id=${reference}`)
      cy.contains('section[aria-label="Tracking reference and status"] span', /^Delivered$/).should('be.visible')
      cy.contains('li', 'Picked up').should('be.visible')
      cy.contains('li', 'In transit').should('be.visible')
      cy.contains('li', 'Delivered').should('be.visible')
    })
  })
})
