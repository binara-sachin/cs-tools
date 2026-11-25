package service

import "testing"

func TestCaseSearchTypeAllowList(t *testing.T) {
	if !validCaseSearchType["product_discussion"] {
		t.Error("search must accept product_discussion")
	}
	for t2 := range validCaseType {
		if !validCaseSearchType[t2] {
			t.Errorf("search must still accept %q", t2)
		}
	}
	if validCaseType["product_discussion"] {
		t.Error("case create/transfer must not accept product_discussion")
	}
}
