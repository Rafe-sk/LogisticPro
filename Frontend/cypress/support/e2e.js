before(() => {
  cy.request({ url: '/api/healthz', followRedirect: false }).then(({ status, body }) => {
    expect(status).to.equal(200)
    expect(body).to.deep.include({ ready: true, isolatedTest: true })
  })
})
