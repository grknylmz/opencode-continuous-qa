# Studio · Print estimate

One A4 art print costs 12 euros. The most important flow is updating a multi-print estimate. Entering 3 into #quantity and clicking #quote must set #total text to exactly "€36". A current defect affects multi-print totals. As a control, entering 1 then clicking #quote must produce "€12". The page initially shows "€12". An invalid quantity (0 or negative) must show "Check quantity" in #total when the user clicks #quote. A valid estimate after an invalid one must recover.
A mobile visitor should see the whole form without scrolling sideways. The quantity field needs an accessible name. The hero should show the edition number "250" at load without redundant DOM updates. Keep the two exported price functions compatible.

Two other reported defects affect the secondary actions.
- Reset (#reset) returns the form to exactly the initial state, even after an error. For example, enter 0 and click Update estimate to show Check quantity. After clicking Reset the input value must be "1", the total must read "€12" and the shipping line (#shipping) must read "Pickup". It currently resets to the wrong defaults.
- Add delivery (#delivery) adds exactly €5 once to the price of the current number of prints, including on repeated clicks. Starting from the initial single print, clicking Add delivery must show "Delivery" in #shipping and "€17" in #total. The delivery fee is currently wrong.
